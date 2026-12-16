import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  bootFlow,
  callTool,
  finish,
  promptOf,
  say,
  type Flow,
  type RunView,
} from './flow-helpers.js';

// Spec 019, CA1: manual runs in single shot and loop mode, and every tool that
// can be enabled on an agent (the memory and rag tools are in their own flows).
// The model replies are queued by the eval; external services are simulated.
const generate = vi.fn();
vi.mock('@mastra/core/agent', async () => {
  const { mockAgentClass } =
    await import('../src/modules/agents/agent-model.testing.js');
  return { Agent: mockAgentClass(() => generate) };
});

// The GitHub CLI is simulated: no eval ever runs the real `gh` (spec 020).
const gh = vi.fn();
vi.mock('../src/modules/tools/github-cli.js', async (importOriginal) => ({
  ...(await importOriginal<
    typeof import('../src/modules/tools/github-cli.js')
  >()),
  runGh: (...args: unknown[]) => gh(...args),
}));

const WEATHER = {
  current: { time: '2026-01-01T00:00', temperature_2m: 21.5 },
  current_units: { temperature_2m: '°C' },
};
const SEARCH_HTML = `<html><body><div id="main"><div><a href="/url?q=https://example.com/a&amp;sa=U"><h3 class="BNeawe vvjwJb AP7Wnd">Museum hours</h3></a><div class="BNeawe s3v9rd">Open from nine to five.</div></div></div></body></html>`;

const respond = (body: string | object, status = 200) =>
  Promise.resolve(
    new Response(typeof body === 'string' ? body : JSON.stringify(body), {
      status,
    }),
  );

describe('runs', () => {
  let flow: Flow;

  beforeEach(async () => {
    generate.mockReset();
    gh.mockReset();
    flow = await bootFlow();
  });
  afterEach(() => flow.close());

  const run = (agentId: string, input: string, extra: object = {}) =>
    flow.api.post(`/agents/${agentId}/run`).send({ input, ...extra });
  const lastRun = async (agentId: string): Promise<RunView> =>
    (await flow.history(agentId)).at(-1) as RunView;
  const observationOf = (view: RunView, tool: string) =>
    view.transitions.find(
      (step) => step.action?.tool === tool && step.observation !== undefined,
    )?.observation ?? '';

  describe('single shot', () => {
    it('[flow:run-single-shot] answers with one model call and records the run', async () => {
      const id = await flow.createAgent();
      generate.mockResolvedValue(say('Hello from the model'));
      const response = await run(id, 'Say hello').expect(200);
      expect(response.body).toEqual({ output: 'Hello from the model' });
      expect(generate).toHaveBeenCalledTimes(1);
      expect(promptOf(generate.mock.calls[0])).toBe('Say hello');
      expect(await lastRun(id)).toMatchObject({
        source: 'manual',
        status: 'succeeded',
        state: 'achieved',
        input: 'Say hello',
        output: 'Hello from the model',
        iterations: 1,
      });
    });

    it('[flow:run-single-shot] sends the earlier turns of the conversation to the model', async () => {
      const id = await flow.createAgent();
      generate.mockResolvedValue(say('Because of the context'));
      await run(id, 'And then?', {
        history: [
          { role: 'user', content: 'Plan a trip' },
          { role: 'assistant', content: 'Where to?' },
        ],
      }).expect(200);
      expect(generate.mock.calls[0]?.[0]).toEqual([
        { role: 'user', content: 'Plan a trip' },
        { role: 'assistant', content: 'Where to?' },
        { role: 'user', content: 'And then?' },
      ]);
    });

    it('[flow:run-single-shot] refuses a draft agent and an invalid payload without calling the model', async () => {
      const draft = await flow.createAgent({ status: 'draft' });
      await run(draft, 'hi').expect(409);
      const active = await flow.createAgent();
      await run(active, '   ').expect(400);
      await flow.api
        .post(`/agents/${active}/run`)
        .send({ input: 'hi', extra: 1 })
        .expect(400);
      expect(generate).not.toHaveBeenCalled();
    });

    it('[flow:run-single-shot] answers 502 without details and records a failed run when the model fails', async () => {
      const id = await flow.createAgent();
      generate.mockRejectedValue(
        new Error('provider exploded: private detail'),
      );
      const response = await run(id, 'hi').expect(502);
      expect(JSON.stringify(response.body)).not.toContain('private detail');
      expect(await lastRun(id)).toMatchObject({
        status: 'failed',
        state: 'failed',
      });
    });
  });

  describe('loop', () => {
    it('[flow:run-loop] calls a tool, observes the result and then answers', async () => {
      const id = await flow.createAgent({
        executionMode: 'loop',
        tools: ['get_temperature'],
      });
      vi.stubGlobal(
        'fetch',
        vi.fn(() => respond(WEATHER)),
      );
      generate
        .mockResolvedValueOnce(
          callTool('get_temperature', { latitude: 1, longitude: 2 }),
        )
        .mockResolvedValueOnce(finish('It is 21.5 degrees.'));
      const response = await run(id, 'How warm is it?').expect(200);
      expect(response.body).toEqual({ output: 'It is 21.5 degrees.' });
      const view = await lastRun(id);
      expect(view).toMatchObject({
        status: 'succeeded',
        state: 'achieved',
        iterations: 2,
      });
      expect(view.transitions.map((step) => step.to)).toEqual(
        expect.arrayContaining([
          'perceiving',
          'reasoning',
          'acting',
          'observing',
          'achieved',
        ]),
      );
      expect(observationOf(view, 'get_temperature')).toContain('21.5');
      // The second perception carries what the tool returned.
      expect(promptOf(generate.mock.calls[1])).toContain('21.5');
    });

    it('[flow:run-loop] answers at once when the model needs no tool', async () => {
      const id = await flow.createAgent({
        executionMode: 'loop',
        tools: ['get_temperature'],
      });
      generate.mockResolvedValueOnce(finish('No tool needed.'));
      await run(id, 'Hi').expect(200);
      expect(generate).toHaveBeenCalledTimes(1);
    });

    it('[flow:run-loop] does not run a tool the agent did not enable and lets the model try again', async () => {
      const id = await flow.createAgent({
        executionMode: 'loop',
        tools: ['get_temperature'],
      });
      const fetchSpy = vi.fn(() => respond('{}'));
      vi.stubGlobal('fetch', fetchSpy);
      generate
        .mockResolvedValueOnce(callTool('os.shell', { command: 'echo nope' }))
        .mockResolvedValueOnce(finish('Could not do that.'));
      await run(id, 'Run a shell command').expect(200);
      const view = await lastRun(id);
      expect(
        view.transitions.some((step) => step.action?.tool === 'os.shell'),
      ).toBe(false);
      expect(promptOf(generate.mock.calls[1])).toContain('not enabled');
      expect(fetchSpy).not.toHaveBeenCalled();
    });

    it('[flow:run-loop] keeps going when a tool fails and records the failure', async () => {
      const id = await flow.createAgent({
        executionMode: 'loop',
        tools: ['get_temperature'],
      });
      vi.stubGlobal(
        'fetch',
        vi.fn(() => respond('down', 503)),
      );
      generate
        .mockResolvedValueOnce(
          callTool('get_temperature', { latitude: 1, longitude: 2 }),
        )
        .mockResolvedValueOnce(finish('The weather service is down.'));
      await run(id, 'Weather?').expect(200);
      const view = await lastRun(id);
      expect(observationOf(view, 'get_temperature')).toMatch(/503|responded/);
      expect(view.status).toBe('succeeded');
    });

    it('[flow:run-loop] stops at the iteration limit of the agent instead of looping forever', async () => {
      const id = await flow.createAgent({
        executionMode: 'loop',
        tools: ['get_temperature'],
        maxIterations: 2,
      });
      vi.stubGlobal(
        'fetch',
        vi.fn(() => respond(WEATHER)),
      );
      generate.mockResolvedValue(
        callTool('get_temperature', { latitude: 1, longitude: 2 }),
      );
      await run(id, 'Keep checking').expect(502);
      expect(generate.mock.calls.length).toBeLessThanOrEqual(2);
      expect(await lastRun(id)).toMatchObject({ status: 'failed' });
    });
  });

  describe('tools', () => {
    /** Runs a loop agent that calls one tool once and then answers; returns the stored observation. */
    async function useTool(tool: string, args: unknown): Promise<string> {
      const id = await flow.createAgent({
        executionMode: 'loop',
        tools: [tool],
      });
      generate
        .mockResolvedValueOnce(callTool(tool, args))
        .mockResolvedValueOnce(finish('Done.'));
      await run(id, `Use ${tool}`).expect(200);
      return observationOf(await lastRun(id), tool);
    }

    it('[flow:run-loop] [tool:get_temperature] reads the temperature of a place', async () => {
      const fetchSpy = vi.fn((_url: unknown) => respond(WEATHER));
      vi.stubGlobal('fetch', fetchSpy);
      expect(
        await useTool('get_temperature', {
          latitude: -23.55,
          longitude: -46.63,
        }),
      ).toContain('21.5');
      expect(String(fetchSpy.mock.calls[0]?.[0])).toContain('open-meteo');
    });

    it('[flow:run-loop] [tool:web_search] returns the results of a search', async () => {
      vi.stubGlobal(
        'fetch',
        vi.fn(() => respond(SEARCH_HTML)),
      );
      const observation = await useTool('web_search', {
        query: 'museum hours',
      });
      expect(observation).toContain('Museum hours');
      expect(observation).toContain('https://example.com/a');
    });

    it('[flow:run-loop] [tool:openai] delegates a prompt to the model API and returns the answer', async () => {
      vi.stubEnv('OPENAI_API_KEY', 'sk-fake-abcdefghijklmnopqrstuvwxyz');
      const fetchSpy = vi.fn(() =>
        respond({
          model: 'gpt-4o-mini',
          choices: [{ message: { content: 'Bonjour' } }],
          usage: { total_tokens: 12, prompt_tokens: 8, completion_tokens: 4 },
        }),
      );
      vi.stubGlobal('fetch', fetchSpy);
      expect(
        await useTool('openai', { prompt: 'Translate hello to French' }),
      ).toContain('Bonjour');
      expect(fetchSpy).toHaveBeenCalledTimes(1);
    });

    it('[flow:run-loop] [tool:run_command] runs an allowlisted program without a shell', async () => {
      vi.stubEnv('COMMAND_ALLOWLIST', 'node');
      const observation = await useTool('run_command', {
        command: 'node',
        args: ['-e', 'console.log("eval-ok")'],
      });
      expect(observation).toContain('eval-ok');
    });

    it('[flow:run-loop] [tool:run_command] refuses a program that is not allowlisted', async () => {
      vi.stubEnv('COMMAND_ALLOWLIST', 'node');
      const observation = await useTool('run_command', {
        command: 'curl',
        args: ['https://example.com'],
      });
      expect(observation).toContain('Command not allowed');
    });

    /** The simulated GitHub CLI: no open issues, the origin label exists, the issue gets number 42. */
    const simulateGithub = () =>
      gh.mockImplementation(async (args: string[]) => {
        const key = `${args[0]} ${args[1]}`;
        const stdout =
          key === 'issue list'
            ? '[]'
            : key === 'label list'
              ? JSON.stringify([{ name: 'almanac-agent' }])
              : 'https://github.com/LenitoArruda/almanac/issues/42\n';
        return { exitCode: 0, stdout, stderr: '' };
      });

    it('[flow:run-loop] [tool:github.create_issue] creates an issue in the configured repository when the operator enabled it', async () => {
      vi.stubEnv('GITHUB_ISSUES_ENABLED', 'true');
      simulateGithub();
      const observation = await useTool('github.create_issue', {
        title: 'Add retry to the webhook sender',
        body: 'Seen twice this week.',
      });
      expect(observation).toContain(
        'https://github.com/LenitoArruda/almanac/issues/42',
      );
      const create = gh.mock.calls
        .map((call) => call[0] as string[])
        .find((args) => args[0] === 'issue' && args[1] === 'create');
      expect(create).toContain('LenitoArruda/almanac');
    });

    it('[flow:run-loop] [tool:github.create_issue] refuses, without calling GitHub, when the operator did not enable it', async () => {
      simulateGithub();
      const observation = await useTool('github.create_issue', {
        title: 'Add retry to the webhook sender',
      });
      expect(observation).toContain('not enabled on this server');
      expect(gh).not.toHaveBeenCalled();
    });

    it('[flow:run-loop] [tool:github.create_issue] stops at the per-run limit', async () => {
      vi.stubEnv('GITHUB_ISSUES_ENABLED', 'true');
      vi.stubEnv('GITHUB_ISSUES_MAX_PER_RUN', '1');
      simulateGithub();
      const id = await flow.createAgent({
        executionMode: 'loop',
        tools: ['github.create_issue'],
      });
      generate
        .mockResolvedValueOnce(
          callTool('github.create_issue', { title: 'First' }),
        )
        .mockResolvedValueOnce(
          callTool('github.create_issue', { title: 'Second' }),
        )
        .mockResolvedValueOnce(finish('Done.'));
      await run(id, 'Open two issues').expect(200);
      const created = gh.mock.calls.filter((call) => {
        const args = call[0] as string[];
        return args[0] === 'issue' && args[1] === 'create';
      });
      expect(created).toHaveLength(1);
      const steps = (await lastRun(id)).transitions.filter(
        (step) => step.observation !== undefined,
      );
      expect(steps.at(-1)?.observation).toContain('limit per run reached');
    });

    it('[flow:run-loop] [tool:os.shell] runs a shell command and returns its output', async () => {
      const observation = await useTool('os.shell', {
        command: 'echo eval-shell-ok',
      });
      expect(observation).toContain('eval-shell-ok');
    });
  });
});
