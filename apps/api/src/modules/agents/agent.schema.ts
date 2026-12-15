import { z } from 'zod';

const cronExpressionSchema = z
  .string()
  .trim()
  .min(1)
  .refine(
    (value) => value.split(/\s+/).length >= 5 && value.split(/\s+/).length <= 6,
    {
      message: 'cron expression must have 5 or 6 fields',
    },
  );

export const agentTriggerInputSchema = z
  .object({
    webhook: z
      .object({
        enabled: z.boolean(),
      })
      .strict()
      .optional(),
    cron: z
      .object({
        enabled: z.boolean(),
        expression: cronExpressionSchema,
        prompt: z.string().trim().max(20000).optional(),
      })
      .strict()
      .optional(),
    agent: z
      .object({
        enabled: z.boolean(),
        agentId: z.string().trim().min(1),
      })
      .strict()
      .optional(),
  })
  .strict()
  .superRefine((value, ctx) => {
    if (!value.webhook && !value.cron && !value.agent) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'trigger must include webhook, cron or agent configuration',
        path: [],
      });
    }

    if (
      [value.webhook, value.cron, value.agent].every(
        (block) => block === undefined || block.enabled === false,
      )
    ) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'at least one trigger must be enabled',
        path: [],
      });
    }
  });

const modelSettingsShape = {
  model: z.string().trim().min(1).max(120).optional(),
  temperature: z.number().min(0).max(2).optional(),
  status: z.enum(['draft', 'active']).optional(),
  tools: z.array(z.string().trim().min(1).max(120)).max(50).optional(),
  executionMode: z.enum(['single_shot', 'loop']).optional(),
  maxIterations: z.number().int().min(1).max(10).optional(),
  requiresApproval: z.boolean().optional(),
};

export const createAgentSchema = z
  .object({
    name: z.string().trim().min(1).max(120),
    description: z.string().trim().max(2000).nullable().optional(),
    instructions: z.string().trim().min(1).max(20000),
    trigger: agentTriggerInputSchema.nullable().optional(),
    ...modelSettingsShape,
  })
  .strict();

export const updateAgentSchema = z
  .object({
    name: z.string().trim().min(1).max(120).optional(),
    description: z.string().trim().max(2000).nullable().optional(),
    instructions: z.string().trim().min(1).max(20000).optional(),
    trigger: agentTriggerInputSchema.nullable().optional(),
    ...modelSettingsShape,
  })
  .strict()
  .refine((value) => Object.keys(value).length > 0, {
    message: 'at least one field must be provided',
  });

// The size of run inputs is checked against the configurable limits of spec 017
// (`validateRunInputSize`), not with fixed numbers here.
export const conversationTurnSchema = z
  .object({
    role: z.enum(['user', 'assistant']),
    content: z.string().min(1),
  })
  .strict();

export const runAgentSchema = z
  .object({
    input: z.string().trim().min(1),
    // Earlier turns of the conversation; the server keeps no conversation state.
    history: z.array(conversationTurnSchema).max(40).optional(),
    // Groups the runs of one conversation in the run history.
    conversationId: z.uuid().optional(),
  })
  .strict();

export const rejectRunSchema = z
  .object({
    reason: z.string().trim().max(500).optional(),
  })
  .strict();

export type CreateAgentSchema = z.infer<typeof createAgentSchema>;
export type UpdateAgentSchema = z.infer<typeof updateAgentSchema>;
