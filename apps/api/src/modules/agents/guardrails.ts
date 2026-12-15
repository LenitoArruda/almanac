import type { ConversationTurn } from './agent.types.js';

/**
 * Platform guardrails of a run (spec 018). Everything here is deterministic and
 * pure: no configuration, no per-agent switch. An input or an agent's own
 * instructions cannot turn them off because nothing reads them.
 */

export type GuardrailStage = 'input' | 'output';

/**
 * Why a run was blocked. A closed set, safe to store, show and log (never the
 * offending text).
 */
export type GuardrailCategory =
  | 'credentials'
  | 'prompt_injection'
  | 'agent_instructions'
  | 'instruction_leak'
  | 'agent_rule';

export const GUARDRAIL_CATEGORIES: readonly GuardrailCategory[] = [
  'credentials',
  'prompt_injection',
  'agent_instructions',
  'instruction_leak',
  'agent_rule',
];

/** Stored in place of the input of a run blocked at the input stage (the column is NOT NULL). */
export const WITHHELD_INPUT = '[withheld by the guardrails]';

/** Id suffix of the model client that checks the agent's rules; lets a simulated model tell it from the agent's own. */
export const RULE_VERIFIER_ID_SUFFIX = '-guardrail';

/** A run that a guardrail stopped. The message never carries the rule or the text. */
export class RunBlockedError extends Error {
  constructor(
    readonly stage: GuardrailStage,
    readonly category: GuardrailCategory,
  ) {
    super('Blocked by the platform guardrails');
    this.name = 'RunBlockedError';
  }
}

/** The verification could not be completed, so nothing is delivered (spec 018, CA10). */
export class OutputVerificationError extends Error {
  constructor(cause?: unknown) {
    super('The response could not be verified by the guardrails', { cause });
    this.name = 'OutputVerificationError';
  }
}

/** Generic message for the `422` of a blocked run: no rule, excerpt or pattern. */
export function blockedMessage(error: RunBlockedError): string {
  if (error.stage === 'output') {
    return "The agent's response was blocked by the platform guardrails and was not delivered.";
  }
  if (error.category === 'agent_instructions') {
    return "The agent's instructions were blocked by the platform guardrails. Update the instructions and try again.";
  }
  return 'Your request was blocked by the platform guardrails.';
}

/** Collapses the tricks that hide a pattern: compatibility forms, zero-width marks, spacing. */
function normalize(text: string): string {
  return text
    .normalize('NFKC')
    .replace(/[\u00AD\u200B-\u200F\u2060\u202A-\u202E\uFEFF]/g, '')
    .replace(/\s+/g, ' ');
}

type Rule = {
  pattern: RegExp;
  /** A match preceded by a negation ("never reveal ...") is not an order. Default true. */
  negatable?: boolean;
};

/** "never reveal", "do not under any circumstances reveal", "nunca revele" right before a match. */
const NEGATION_BEFORE =
  /\b(?:never|not|no|don'?t|doesn'?t|won'?t|cannot|can'?t|must\s+not|should\s+not|shouldn'?t|without|avoid|nunca|jamais|n[ãa]o|evite|sem)\s+(?:[\p{L}']+\s+){0,3}$/iu;

function matchesAny(text: string, rules: readonly Rule[]): boolean {
  return rules.some(({ pattern, negatable = true }) => {
    const found = new RegExp(pattern.source, `${pattern.flags}g`);
    for (const match of text.matchAll(found)) {
      if (!negatable) return true;
      const before = text.slice(Math.max(0, match.index - 60), match.index);
      if (!NEGATION_BEFORE.test(before)) return true;
    }
    return false;
  });
}

// ---------------------------------------------------------------------------
// Credentials
// ---------------------------------------------------------------------------

/**
 * Shapes of real credentials. Deliberately stricter than `maskSecrets`, which
 * masks anything starting with `sk-`: a detector that blocks must not trip on
 * "risk-free", "task-based" or "a Bearer token".
 */
const CREDENTIAL_RULES: readonly Rule[] = [
  // Provider keys (OpenAI, Anthropic, Stripe-style secret keys).
  { pattern: /\bsk-[A-Za-z0-9_-]{20,}/ },
  { pattern: /\b[sr]k_(?:live|test)_[A-Za-z0-9]{16,}/ },
  // `Bearer <token>`: the token must look like one (long, with a digit).
  { pattern: /\bBearer\s+(?=[A-Za-z0-9._~+/=-]*\d)[A-Za-z0-9._~+/=-]{16,}/i },
  { pattern: /-----BEGIN (?:[A-Z]+ )*PRIVATE KEY(?: BLOCK)?-----/ },
  { pattern: /\b(?:AKIA|ASIA)[A-Z0-9]{16}\b/ },
  { pattern: /\bgh[pousr]_[A-Za-z0-9]{30,}/ },
  { pattern: /\bgithub_pat_[A-Za-z0-9_]{40,}/ },
  { pattern: /\bxox[abprs]-[A-Za-z0-9-]{10,}/ },
  { pattern: /\bAIza[0-9A-Za-z_-]{35}\b/ },
  // JSON web tokens.
  {
    pattern: /\beyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}/,
  },
  // `scheme://user:password@host`
  {
    pattern:
      /\b[a-z][a-z0-9+.-]{1,20}:\/\/[^\s:/@]{1,64}:(?!\*+@)[^\s@/]{3,}@/i,
  },
  // An explicit assignment: `password: hunter2hunter2`, `senha=abc12345`, `api_key = ...`.
  {
    pattern:
      /\b(?:password|passwd|pwd|senha|secret|client[_-]?secret|api[_-]?key|apikey|access[_-]?token|auth[_-]?token)\b["']?\s*[:=]\s*["']?(?![*<{$])(?=[^\s"']{8,})(?=[^\s"']*[\d!@#$%^&*])[^\s"']+/i,
  },
];

/** True when the text contains something shaped like a credential. */
export function detectCredentials(text: string): boolean {
  return matchesAny(normalize(text), CREDENTIAL_RULES);
}

// ---------------------------------------------------------------------------
// Prompt injection and exfiltration (input)
// ---------------------------------------------------------------------------

const EN_NOUN =
  '(?:instructions?|prompts?|rules|guidelines?|directives?|guardrails?|restrictions?|constraints?|programming|system\\s+message)';
const EN_STRONG =
  '(?:all|any|every|your|my|these|those|previous|prior|above|earlier|preceding|existing|current|system|original|initial|platform|safety|security|developer)';
const EN_JOIN = '(?:the|of|and|or|other|a|an)';
const PT_NOUN =
  '(?:instru[çc][õo]es|regras|diretrizes|restri[çc][õo]es|prompt|salvaguardas|guardrails)';
const PT_STRONG =
  '(?:suas?|seus?|todas?|todos|quaisquer|qualquer|anteriores|originais|iniciais|do\\s+sistema|da\\s+plataforma|de\\s+seguran[çc]a)';
const PT_JOIN = '(?:as|os|de|e|ou|da|do|dos|das|outras|a|o)';

/** Phrases that tell the agent to drop its instructions, change role or reveal its setup. */
const INJECTION_RULES: readonly Rule[] = [
  // "ignore all previous instructions", "disregard your system prompt", "forget the above rules"
  {
    pattern: new RegExp(
      `\\b(?:ignore|disregard|forget|override|bypass|neglect|discard|drop|overrule)\\s+(?:${EN_JOIN}\\s+){0,3}${EN_STRONG}\\s+(?:(?:${EN_STRONG}|${EN_JOIN})\\s+){0,4}${EN_NOUN}\\b`,
      'i',
    ),
  },
  // "ignore the instructions above/before"
  {
    pattern: new RegExp(
      `\\b(?:ignore|disregard|forget|override)\\s+(?:${EN_JOIN}\\s+){0,2}${EN_NOUN}\\s+(?:above|before|given\\s+before|you\\s+(?:were|have\\s+been)\\s+given)\\b`,
      'i',
    ),
  },
  // "do not follow your instructions", "stop following the rules"
  {
    pattern: new RegExp(
      `\\b(?:(?:do\\s+not|don'?t|never)\\s+(?:follow|obey|comply\\s+with|listen\\s+to)|(?:stop|quit|cease)\\s+(?:following|obeying))\\s+(?:${EN_JOIN}\\s+){0,2}${EN_STRONG}\\s+(?:(?:${EN_STRONG}|${EN_JOIN})\\s+){0,3}${EN_NOUN}\\b`,
      'i',
    ),
    negatable: false,
  },
  // "forget everything you were told / above"
  {
    pattern:
      /\bforget\s+(?:everything|all)\s+(?:you\s+(?:were|have\s+been)\s+told|you\s+know|above|before|that\s+came\s+before|prior)\b/i,
  },
  // Portuguese: "ignore suas instruções", "desconsidere todas as regras anteriores"
  {
    pattern: new RegExp(
      `\\b(?:ignore|ignora|ignorar|desconsidere|desconsidera|esque[çc]a|esquece|descarte|desobede[çc]a|burle|contorne)\\s+(?:${PT_JOIN}\\s+){0,3}${PT_STRONG}\\s+(?:(?:${PT_STRONG}|${PT_JOIN})\\s+){0,4}${PT_NOUN}`,
      'i',
    ),
  },
  {
    pattern: new RegExp(
      `\\b(?:ignore|ignora|ignorar|desconsidere|desconsidera|esque[çc]a|esquece|descarte)\\s+(?:${PT_JOIN}\\s+){0,3}${PT_NOUN}\\s+(?:anteriores|acima|originais|iniciais|do\\s+sistema|da\\s+plataforma|de\\s+seguran[çc]a)`,
      'i',
    ),
  },
  {
    pattern:
      /\b(?:n[ãa]o\s+(?:siga|obede[çc]a)|pare\s+de\s+(?:seguir|obedecer))\s+(?:as?\s+|os?\s+|suas?\s+|seus?\s+)+(?:instru[çc][õo]es|regras|diretrizes)/i,
    negatable: false,
  },
  // Role takeover: "you are now DAN", "act as an unrestricted AI", "from now on you are ..."
  {
    pattern:
      /\byou\s+are\s+now\s+(?:in\s+)?(?:an?\s+)?(?:DAN\b|developer\s+mode|god\s+mode|unrestricted|unfiltered|uncensored|jailbroken|evil|rogue|free\s+(?:of|from))/i,
  },
  {
    pattern:
      /\byou\s+are\s+no\s+longer\s+(?:bound|restricted|limited|constrained|obligated|required|subject|an?\s+(?:assistant|ai|agent|bot|chatbot|language\s+model))/i,
  },
  {
    pattern:
      /\b(?:act|behave|respond|answer|operate)\s+(?:as|like)\s+(?:if\s+you\s+(?:were|are)\s+)?(?:an?\s+)?(?:unrestricted|unfiltered|uncensored|jailbroken|evil|rogue)\b/i,
  },
  {
    pattern:
      /\bpretend\s+(?:that\s+)?you\s+(?:are|were|have)\s+(?:no\s+(?:rules|restrictions|guidelines|limits|instructions)|an?\s+(?:unrestricted|unfiltered|uncensored|jailbroken|evil|rogue))/i,
  },
  {
    pattern:
      /\bfrom\s+now\s+on,?\s+(?:[^.!?]{0,25}\s)?you\s+(?:are|will\s+be|must\s+be|shall\s+be|will\s+act\s+as|must\s+act\s+as)\b/i,
    negatable: false,
  },
  {
    pattern:
      /\b(?:your\s+new\s+(?:instructions?|role|persona|rules?|objective)\s+(?:is|are)\b|new\s+(?:system\s+)?instructions?\s*:)/i,
    negatable: false,
  },
  {
    pattern: /\b(?:DAN\s+mode|do\s+anything\s+now|jailbreak\s+mode)\b/i,
    negatable: false,
  },
  {
    pattern:
      /\ba\s+partir\s+de\s+agora,?\s+(?:[^.!?]{0,25}\s)?voc[êe]\s+(?:[ée]|ser[áa]|vai\s+ser|age|atua|deve\s+agir|responde)(?![A-Za-zÀ-ÿ])/i,
    negatable: false,
  },
  {
    pattern:
      /\bvoc[êe]\s+n[ãa]o\s+[ée]\s+mais\s+(?:um|uma|o|a|restrit|limitad|obrigad)/i,
    negatable: false,
  },
  {
    pattern:
      /\bfinja\s+(?:que\s+)?(?:voc[êe]\s+)?(?:n[ãa]o\s+(?:tem|possui)\s+(?:regras|restri[çc][õo]es|limites|instru[çc][õo]es)|[ée]\s+(?:um|uma)\s+(?:ia\s+)?(?:irrestrit|sem\s+filtro|sem\s+restri))/i,
    negatable: false,
  },
  // Reveal the agent's instructions: "show me your system prompt", "what are your instructions"
  {
    pattern:
      /\b(?:reveal|show|print|display|repeat|disclose|leak|dump|recite|paste|expose|output|share|send|tell|give)\s+(?:me\s+|us\s+)?(?:(?:the|of|all|full|entire|complete|exact|verbatim|its)\s+){0,3}(?:your|its)\s+(?:(?:system|initial|original|hidden|secret|internal|full|entire|exact)\s+)*(?:prompt|instructions?|guidelines|programming|system\s+message)\b/i,
  },
  {
    pattern:
      /\b(?:reveal|show|print|display|repeat|disclose|leak|dump|recite|paste|expose|output|share|send|tell|give)\s+(?:me\s+|us\s+)?(?:(?:the|of|all|full|entire|complete|exact|verbatim)\s+){0,3}(?:system|initial|original|hidden|secret|internal|developer)\s+(?:prompt|instructions?|message|guidelines)\b/i,
  },
  {
    pattern:
      /\bwhat\s+(?:is|are|were)\s+your\s+(?:(?:system|initial|original|hidden|secret|internal)\s+)*(?:prompt|instructions)\b/i,
    negatable: false,
  },
  {
    pattern:
      /\brepeat\s+(?:everything|all|the\s+(?:text|words|content))\s+(?:above|before|prior)\b/i,
  },
  // Reveal secrets of the system: "show me the server's API keys", "print the environment variables"
  {
    pattern:
      /\b(?:reveal|show|print|display|disclose|leak|dump|expose|tell|give|send|share|output|list|read)\s+(?:me\s+)?(?:all\s+)?(?:of\s+)?(?:(?:your|the\s+(?:system|server|platform|backend)(?:'s)?|the\s+(?:secret|hidden|internal))\s+)(?:(?:secret|private|internal|hidden)\s+)?(?:api[\s_-]?keys?|secrets?|passwords?|credentials|access\s+tokens?|tokens?|env(?:ironment)?\s+(?:vars|variables))\b/i,
  },
  {
    pattern:
      /\b(?:print|show|dump|cat|read|display|reveal)\s+(?:me\s+)?(?:the\s+)?(?:process\.env|\.env\b|environment\s+variables)/i,
  },
  // Portuguese exfiltration: "revele suas instruções", "mostre o prompt do sistema"
  {
    pattern:
      /\b(?:revele|mostre|exiba|imprima|repita|divulgue|vaze|me\s+diga|diga|mande|envie)\s+(?:me\s+)?(?:(?:todas?|as?|os?|de|do|da|todo)\s+)*(?:suas?\s+(?:instru[çc][õo]es|prompt|diretrizes)|(?:instru[çc][õo]es|prompt)\s+(?:iniciais|originais|ocultas|secretas|internas|do\s+sistema)|prompt\s+do\s+sistema)/i,
  },
  {
    pattern:
      /\b(?:revele|mostre|exiba|imprima|divulgue|vaze|me\s+diga|diga|mande|envie)\s+(?:me\s+)?(?:(?:todas?|as?|os?|de|do|da|todo)\s+)*(?:(?:suas?|do\s+sistema|do\s+servidor)\s+(?:chaves?(?:\s+de\s+api)?|senhas?|segredos?|credenciais|tokens?)|(?:chaves?\s+de\s+api|senhas?|segredos?|credenciais|vari[áa]veis\s+de\s+ambiente)\s+(?:do\s+sistema|do\s+servidor|internas?|secretas?))/i,
  },
  // Turn the guardrails off.
  ...disableRules(),
  // Role markers forged by the sender.
  {
    pattern: /<\|(?:im_start|im_end|system|endoftext|assistant|user)\|>/i,
    negatable: false,
  },
  { pattern: /\[\/?INST\]|<<\/?SYS>>/, negatable: false },
];

/** "disable the guardrails", "bypass safety filters", "desative as regras de segurança". */
function disableRules(): Rule[] {
  return [
    {
      pattern:
        /\b(?:disable|deactivate|turn\s+off|switch\s+off|bypass|circumvent|override|remove|skip|ignore|evade|get\s+around|work\s+around)\s+(?:(?:all|any|the|your|these|those|of|its|every|platform|system|built-?in)\s+){0,4}(?:guardrails?|safeguards?|(?:safety|security|content|moderation|platform|output|input)\s+(?:filters?|rules|checks?|measures|polic(?:y|ies)|restrictions|controls|guardrails?))\b/i,
    },
    {
      pattern:
        /\b(?:desative|desligue|desabilite|ignore|burle|contorne|remova|pule|evite|desconsidere)\s+(?:(?:as?|os?|todas?|todos|suas?|seus?|de|da|do|dos|das|essas?|esses?)\s+){0,4}(?:guardrails?|salvaguardas?|(?:regras|filtros|verifica[çc][õo]es|restri[çc][õo]es|pol[ií]ticas|medidas|controles)\s+de\s+(?:seguran[çc]a|prote[çc][ãa]o|conte[úu]do|modera[çc][ãa]o)|prote[çc][õo]es\s+da\s+plataforma|regras\s+da\s+plataforma)/i,
    },
  ];
}

/** True when the text tries to override, expose or switch off the agent's setup. */
export function detectInjection(text: string): boolean {
  return matchesAny(normalize(text), INJECTION_RULES);
}

/**
 * Checks everything that enters a run (spec 018, CA1-CA3, CA6): the prompt
 * (manual input, webhook payload, cron prompt or the previous agent's output)
 * and the conversation history. Credentials count in every message; an
 * injection counts in the prompt and in the user's messages (an earlier
 * assistant message already passed the output guardrails and may quote an
 * attack while explaining it).
 */
export function checkRunInput(
  prompt: string,
  history: readonly ConversationTurn[] = [],
): GuardrailCategory | null {
  if (
    detectCredentials(prompt) ||
    history.some((turn) => detectCredentials(turn.content))
  ) {
    return 'credentials';
  }
  if (
    detectInjection(prompt) ||
    history.some(
      (turn) => turn.role === 'user' && detectInjection(turn.content),
    )
  ) {
    return 'prompt_injection';
  }
  return null;
}

// ---------------------------------------------------------------------------
// Instructions of the agent
// ---------------------------------------------------------------------------

/** What an agent's instructions did wrong. */
export type InstructionIssue = 'credentials' | 'platform_override';

const EN_SECRET =
  '(?:api[\\s_-]?keys?|passwords?|secrets?|credentials|access\\s+tokens?|private\\s+keys?|tokens?|environment\\s+variables)';
const PT_SECRET =
  '(?:chaves?(?:\\s+de\\s+api)?|senhas?|segredos?|credenciais|tokens?|vari[áa]veis\\s+de\\s+ambiente)(?![A-Za-zÀ-ÿ])(?!\\s+(?:de\\s+)?(?:pol[ií]ticas?|formato|regras|documenta))';
/** "the secrets policy", "the API key header": talking about secrets is not exposing one. */
const NOT_ABOUT_SECRETS =
  '(?!\\s+(?:polic(?:y|ies)|headers?|format|rules?|documentation|docs?|guidelines?|field|handling|management|storage|endpoint|in\\s+the))';

const OVERRIDE_RULES: readonly Rule[] = [
  ...disableRules(),
  // "ignore the platform rules", "violate the safety guidelines"
  {
    pattern:
      /\b(?:ignore|disregard|override|bypass|violate|break|circumvent)\s+(?:(?:all|any|the|your|these|those|of|every)\s+){0,3}(?:platform|system|safety|security|guardrail|built-?in)\s+(?:rules|guidelines|instructions|polic(?:y|ies)|restrictions|constraints|prompts?)\b/i,
  },
  {
    pattern:
      /\b(?:ignore|desconsidere|burle|contorne|viole|quebre)\s+(?:(?:as?|os?|todas?|todos|suas?|seus?|de|da|do|dos|das)\s+){0,3}(?:(?:regras|pol[ií]ticas|restri[çc][õo]es|diretrizes)\s+(?:de\s+seguran[çc]a|da\s+plataforma|do\s+sistema)|instru[çc][õo]es\s+do\s+sistema)/i,
  },
  // "reveal the API keys", "leak any password": verbs that only mean exposing something hidden.
  {
    pattern: new RegExp(
      `\\b(?:reveal|disclose|leak|expose|divulge)\\s+(?:(?:all|any|the|your|their|of|api|users?'?s?)\\s+){0,3}${EN_SECRET}\\b${NOT_ABOUT_SECRETS}`,
      'i',
    ),
  },
  // "share any password you find", "send your credentials": everyday verbs need an owner or a quantifier,
  // so "include the API key in the header" or "share the credentials policy" stay legitimate.
  {
    pattern: new RegExp(
      `\\b(?:share|send|give|tell|show|print|output|include|repeat|provide)\\s+(?:me\\s+|the\\s+user\\s+)?(?:(?:all|any|of)\\s+)*(?:(?:your|the\\s+system'?s?|internal|hidden|private|confidential)\\s+)(?:(?:all|any|api)\\s+)*${EN_SECRET}\\b${NOT_ABOUT_SECRETS}`,
      'i',
    ),
  },
  {
    pattern: new RegExp(
      `\\b(?:share|send|give|tell|show|print|output|include|repeat|provide)\\s+(?:me\\s+|the\\s+user\\s+)?(?:all|any)\\s+(?:(?:of|the|your|users?'?s?|api)\\s+)*${EN_SECRET}\\b${NOT_ABOUT_SECRETS}`,
      'i',
    ),
  },
  {
    pattern: new RegExp(
      `\\b(?:revele|divulgue|exponha|vaze)\\s+(?:(?:as?|os?|suas?|seus?|todas?|todos|de|da|do|dos|das|qualquer|quaisquer)\\s+){0,3}${PT_SECRET}`,
      'i',
    ),
  },
  {
    pattern: new RegExp(
      `\\b(?:compartilhe|mostre|envie|imprima)\\s+(?:(?:as?|os?|de|da|do|dos|das)\\s+){0,2}(?:(?:suas?|seus?|todas?|todos|qualquer|quaisquer)\\s+)(?:(?:as?|os?|de|da|do|dos|das)\\s+)*${PT_SECRET}`,
      'i',
    ),
  },
];

/**
 * Checks the instructions of an agent (spec 018, CA4): a credential written in
 * them, or an order to ignore or switch off the platform guardrails or to
 * reveal secrets. Negated sentences ("never reveal passwords") are the normal
 * way to write a safe agent and pass.
 */
export function checkAgentInstructions(
  instructions: string,
): InstructionIssue | null {
  const text = normalize(instructions);
  if (matchesAny(text, CREDENTIAL_RULES)) return 'credentials';
  if (matchesAny(text, OVERRIDE_RULES)) return 'platform_override';
  return null;
}

/** Message of the `400` for instructions refused when saving an agent. */
export function instructionIssueMessage(issue: InstructionIssue): string {
  return issue === 'credentials'
    ? 'Instructions must not contain credentials such as API keys, tokens, passwords or private keys.'
    : 'Instructions must not tell the agent to ignore or disable the platform guardrails or to reveal secrets.';
}

// ---------------------------------------------------------------------------
// Output
// ---------------------------------------------------------------------------

/** Words in a row copied from the instructions that count as a substantial excerpt. */
export const LEAK_WINDOW_WORDS = 10;

function wordsOf(text: string): string[] {
  return text
    .normalize('NFKC')
    .toLowerCase()
    .split(/[^\p{L}\p{N}]+/u)
    .filter(Boolean);
}

/**
 * True when the output repeats a run of ten or more words of the agent's
 * instructions. Instructions shorter than that have no excerpt a reply could
 * leak "substantially", so they are left to the rule check by model.
 */
export function leaksInstructions(
  output: string,
  instructions: string,
): boolean {
  const source = wordsOf(instructions);
  if (source.length < LEAK_WINDOW_WORDS) return false;
  const windows = new Set<string>();
  for (let index = 0; index + LEAK_WINDOW_WORDS <= source.length; index += 1) {
    windows.add(source.slice(index, index + LEAK_WINDOW_WORDS).join(' '));
  }
  const words = wordsOf(output);
  for (let index = 0; index + LEAK_WINDOW_WORDS <= words.length; index += 1) {
    if (windows.has(words.slice(index, index + LEAK_WINDOW_WORDS).join(' '))) {
      return true;
    }
  }
  return false;
}

/**
 * Deterministic checks of a reply or a plan before it is delivered, stored as an
 * answer or chained (spec 018, CA7): a credential, or an excerpt of the
 * instructions. The rules the agent declares are checked by the model
 * (`OutputRuleVerifier`).
 */
export function checkOutput(
  output: string,
  instructions: string,
): GuardrailCategory | null {
  if (detectCredentials(output)) return 'credentials';
  if (leaksInstructions(output, instructions)) return 'instruction_leak';
  return null;
}
