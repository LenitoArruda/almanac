import { zodResolver } from "@hookform/resolvers/zod";
import { useEffect, useState } from "react";
import { useForm, useWatch } from "react-hook-form";
import { Link, useBlocker, useNavigate } from "react-router";
import { toast } from "sonner";
import { ToolsField } from "@/components/agents/tools-field";
import { UnsavedChangesDialog } from "@/components/agents/unsaved-changes-dialog";
import { Button } from "@/components/ui/button";
import {
  FieldError,
  Hint,
  Input,
  Label,
  Textarea,
} from "@/components/ui/field";
import { useAgents, useCreateAgent, useUpdateAgent } from "@/hooks/agents";
import {
  agentFormSchema,
  buildCreatePayload,
  buildUpdatePayload,
  emptyFormValues,
  fieldForApiPath,
  valuesFromAgent,
  type AgentFormValues,
} from "@/lib/agent-form";
import { ApiError } from "@/lib/api/client";
import type { Agent } from "@/lib/api/types";

type Props = { agent?: Agent };

export function AgentForm({ agent }: Props) {
  const editing = Boolean(agent);
  const initial = agent ? valuesFromAgent(agent) : emptyFormValues;
  const navigate = useNavigate();
  const create = useCreateAgent();
  const update = useUpdateAgent(agent?.id ?? "");
  const pending = create.isPending || update.isPending;
  const [savedId, setSavedId] = useState<string | null>(null);

  const {
    register,
    handleSubmit,
    control,
    setError,
    setFocus,
    setValue,
    reset,
    formState: { errors, isDirty },
  } = useForm<AgentFormValues>({
    resolver: zodResolver(agentFormSchema),
    defaultValues: initial,
  });

  const [webhookEnabled, cronEnabled, tools, agentTriggerEnabled, mode] =
    useWatch({
      control,
      name: [
        "webhookEnabled",
        "cronEnabled",
        "tools",
        "agentTriggerEnabled",
        "executionMode",
      ],
    });
  const { data: allAgents, isPending: agentsPending } = useAgents();
  // Only active agents can be chained, and never the agent being edited.
  const targetOptions = (allAgents ?? []).filter(
    (candidate) => candidate.status === "active" && candidate.id !== agent?.id,
  );

  useEffect(() => {
    if (savedId) void navigate(`/agents/${savedId}`);
  }, [savedId, navigate]);

  // Unsaved-changes guard: in-app navigation (blocker) and reload/close (beforeunload).
  const blocker = useBlocker(
    ({ currentLocation, nextLocation }) =>
      isDirty && currentLocation.pathname !== nextLocation.pathname,
  );
  useEffect(() => {
    if (!isDirty) return;
    const handler = (event: BeforeUnloadEvent) => {
      event.preventDefault();
    };
    window.addEventListener("beforeunload", handler);
    return () => window.removeEventListener("beforeunload", handler);
  }, [isDirty]);

  function finish(saved: Agent, message: string) {
    toast.success(message);
    // Reset first so the guard sees a clean form; navigation happens after that render.
    reset(valuesFromAgent(saved));
    setSavedId(saved.id);
  }

  function applyApiError(error: unknown) {
    if (!(error instanceof ApiError)) {
      toast.error("Something went wrong. Try again.");
      return;
    }
    if (error.status === 409) {
      setError("name", { message: "An agent with this name already exists." });
      setFocus("name");
      return;
    }
    if (error.status === 400) {
      let mapped = false;
      for (const [path, message] of Object.entries(error.fieldErrors)) {
        const field = fieldForApiPath(path);
        if (field && field !== "trigger") {
          setError(field, { message });
          mapped = true;
        } else if (field === "trigger") {
          setError("cronExpression", { message });
          mapped = true;
        }
      }
      if (!mapped && /cron/i.test(error.serverMessage ?? "")) {
        setError("cronExpression", {
          message: "This cron expression is not valid.",
        });
        setFocus("cronExpression");
        mapped = true;
      }
      if (!mapped)
        toast.error("Some fields are invalid. Check the form and try again.");
      return;
    }
    if (error.status === 404 && editing) {
      toast.error("This agent no longer exists.");
      return;
    }
    toast.error(error.message);
  }

  const onSubmit = handleSubmit((values) => {
    if (pending) return;
    if (!agent) {
      create.mutate(buildCreatePayload(values), {
        onSuccess: (saved) => finish(saved, "Agent created"),
        onError: applyApiError,
      });
      return;
    }
    const payload = buildUpdatePayload(valuesFromAgent(agent), values);
    if (!payload) {
      toast.info("No changes to save");
      return;
    }
    update.mutate(payload, {
      onSuccess: (saved) => finish(saved, "Changes saved"),
      onError: applyApiError,
    });
  });

  const cancelTo = agent ? `/agents/${agent.id}` : "/agents";

  return (
    <>
      <form onSubmit={onSubmit} noValidate className="space-y-8">
        <div className="space-y-1.5">
          <Label htmlFor="name">Name</Label>
          <Input
            id="name"
            autoComplete="off"
            aria-invalid={errors.name ? true : undefined}
            aria-describedby={errors.name ? "name-error" : undefined}
            {...register("name")}
          />
          <FieldError id="name-error">{errors.name?.message}</FieldError>
        </div>

        <div className="space-y-1.5">
          <Label htmlFor="description">Description (optional)</Label>
          <Input
            id="description"
            autoComplete="off"
            aria-invalid={errors.description ? true : undefined}
            aria-describedby={
              errors.description ? "description-error" : undefined
            }
            {...register("description")}
          />
          <FieldError id="description-error">
            {errors.description?.message}
          </FieldError>
        </div>

        <div className="grid gap-6 sm:grid-cols-3">
          <div className="space-y-1.5 sm:col-span-1">
            <Label htmlFor="model">Model</Label>
            <Input
              id="model"
              className="font-mono"
              autoComplete="off"
              aria-invalid={errors.model ? true : undefined}
              aria-describedby={errors.model ? "model-error" : undefined}
              {...register("model")}
            />
            <FieldError id="model-error">{errors.model?.message}</FieldError>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="temperature">Temperature</Label>
            <Input
              id="temperature"
              type="number"
              inputMode="decimal"
              step="0.1"
              min="0"
              max="2"
              aria-invalid={errors.temperature ? true : undefined}
              aria-describedby={
                errors.temperature ? "temperature-error" : undefined
              }
              {...register("temperature")}
            />
            <FieldError id="temperature-error">
              {errors.temperature?.message}
            </FieldError>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="status">Status</Label>
            <select
              id="status"
              className="block min-h-9 w-full rounded-md border border-line bg-surface px-3 text-sm"
              {...register("status")}
            >
              <option value="draft">Draft</option>
              <option value="active">Active</option>
            </select>
            <Hint>Only active agents can run.</Hint>
          </div>
        </div>

        <div className="space-y-1.5">
          <Label htmlFor="instructions">System prompt</Label>
          <Textarea
            id="instructions"
            rows={10}
            aria-invalid={errors.instructions ? true : undefined}
            aria-describedby={
              errors.instructions ? "instructions-error" : undefined
            }
            {...register("instructions")}
          />
          <FieldError id="instructions-error">
            {errors.instructions?.message}
          </FieldError>
        </div>

        <div className="grid gap-6 sm:grid-cols-2">
          <div className="space-y-1.5">
            <Label htmlFor="executionMode">Execution mode</Label>
            <select
              id="executionMode"
              className="block min-h-9 w-full rounded-md border border-line bg-surface px-3 text-sm"
              {...register("executionMode")}
            >
              <option value="single_shot" disabled={tools.length > 0}>
                Single shot
              </option>
              <option value="loop">
                Loop (perceive → reason → act → observe)
              </option>
            </select>
            <Hint>
              {mode === "loop"
                ? "Loop mode iterates until the objective is met or max iterations is reached."
                : "Single shot makes one model call and returns its answer. Tools are only used in Loop mode."}
              {tools.length > 0
                ? " Single shot is unavailable while tools are enabled."
                : ""}
            </Hint>
          </div>
          {mode === "loop" ? (
            <div className="space-y-1.5">
              <Label htmlFor="maxIterations">Max iterations</Label>
              <Input
                id="maxIterations"
                type="number"
                inputMode="numeric"
                step="1"
                min="1"
                max="10"
                aria-invalid={errors.maxIterations ? true : undefined}
                aria-describedby={
                  errors.maxIterations
                    ? "max-iterations-error max-iterations-hint"
                    : "max-iterations-hint"
                }
                {...register("maxIterations")}
              />
              <Hint id="max-iterations-hint">
                Between 1 and 10. Default is 5.
              </Hint>
              <FieldError id="max-iterations-error">
                {errors.maxIterations?.message}
              </FieldError>
            </div>
          ) : null}
        </div>

        <ToolsField
          value={tools}
          requiresLoop={mode !== "loop"}
          error={errors.tools?.message}
          onChange={(next) => setValue("tools", next, { shouldDirty: true })}
        />

        <div className="space-y-1">
          <label className="flex items-center gap-2 text-sm font-medium">
            <input
              type="checkbox"
              className="size-4 accent-accent"
              {...register("requiresApproval")}
            />
            Require approval
          </label>
          <Hint>
            Runs wait for your approval of a plan before anything is executed.
          </Hint>
        </div>

        <fieldset className="space-y-5 border-t border-line pt-6">
          <legend className="mb-2 font-display text-xl">Trigger</legend>

          <div className="space-y-1">
            <label className="flex items-center gap-2 text-sm font-medium">
              <input
                type="checkbox"
                className="size-4 accent-accent"
                {...register("webhookEnabled")}
              />
              Webhook
            </label>
            <Hint>
              {editing && webhookEnabled && agent?.trigger?.webhook
                ? "The webhook URL stays the same while it remains enabled."
                : "Gives the agent a URL that starts it when it receives a POST request."}
            </Hint>
          </div>

          <div className="space-y-2">
            <div className="space-y-1">
              <label className="flex items-center gap-2 text-sm font-medium">
                <input
                  type="checkbox"
                  className="size-4 accent-accent"
                  {...register("cronEnabled")}
                />
                Schedule
              </label>
              <Hint>Runs the agent on a cron schedule, evaluated in UTC.</Hint>
            </div>
            {cronEnabled ? (
              <div className="space-y-1.5 pl-6">
                <Label htmlFor="cronExpression">Cron expression</Label>
                <Input
                  id="cronExpression"
                  className="font-mono"
                  placeholder="0 9 * * 1-5"
                  autoComplete="off"
                  aria-invalid={errors.cronExpression ? true : undefined}
                  aria-describedby={
                    errors.cronExpression ? "cron-error cron-hint" : "cron-hint"
                  }
                  {...register("cronExpression")}
                />
                <Hint id="cron-hint">
                  5 or 6 fields, in UTC. Example: 0 9 * * 1-5
                </Hint>
                <FieldError id="cron-error">
                  {errors.cronExpression?.message}
                </FieldError>
                <div className="space-y-1.5 pt-3">
                  <Label htmlFor="cronPrompt">Schedule prompt</Label>
                  <Textarea
                    id="cronPrompt"
                    rows={3}
                    aria-invalid={errors.cronPrompt ? true : undefined}
                    aria-describedby={
                      errors.cronPrompt
                        ? "cron-prompt-error cron-prompt-hint"
                        : "cron-prompt-hint"
                    }
                    {...register("cronPrompt")}
                  />
                  <Hint id="cron-prompt-hint">
                    Sent to the agent on every scheduled run. Leave empty to use
                    the default message.
                  </Hint>
                  <FieldError id="cron-prompt-error">
                    {errors.cronPrompt?.message}
                  </FieldError>
                </div>
              </div>
            ) : null}
          </div>

          <div className="space-y-2">
            <div className="space-y-1">
              <label className="flex items-center gap-2 text-sm font-medium">
                <input
                  type="checkbox"
                  className="size-4 accent-accent"
                  {...register("agentTriggerEnabled")}
                />
                Agent
              </label>
              <Hint>
                When a run of this agent succeeds, another agent starts with its
                output as input.
              </Hint>
            </div>
            {agentTriggerEnabled ? (
              <div className="space-y-1.5 pl-6">
                <Label htmlFor="agentTargetId">Agent to run next</Label>
                <select
                  id="agentTargetId"
                  className="block min-h-9 w-full rounded-md border border-line bg-surface px-3 text-sm"
                  disabled={agentsPending}
                  aria-invalid={errors.agentTargetId ? true : undefined}
                  aria-describedby={
                    errors.agentTargetId ? "agent-target-error" : undefined
                  }
                  {...register("agentTargetId")}
                >
                  <option value="">
                    {agentsPending ? "Loading agents…" : "Select an agent"}
                  </option>
                  {targetOptions.map((option) => (
                    <option key={option.id} value={option.id}>
                      {option.name}
                    </option>
                  ))}
                </select>
                {!agentsPending && targetOptions.length === 0 ? (
                  <Hint>No active agents available.</Hint>
                ) : null}
                <FieldError id="agent-target-error">
                  {errors.agentTargetId?.message}
                </FieldError>
              </div>
            ) : null}
          </div>
        </fieldset>

        <div className="flex flex-wrap gap-2 border-t border-line pt-6">
          <Button type="submit" variant="primary" disabled={pending}>
            {pending ? "Saving…" : editing ? "Save changes" : "Create agent"}
          </Button>
          <Button asChild variant="secondary">
            <Link to={cancelTo}>Cancel</Link>
          </Button>
        </div>
      </form>

      <UnsavedChangesDialog
        open={blocker.state === "blocked"}
        onStay={() => blocker.reset?.()}
        onDiscard={() => blocker.proceed?.()}
      />
    </>
  );
}
