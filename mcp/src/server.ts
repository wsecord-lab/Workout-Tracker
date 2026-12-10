import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import * as data from "./data";
import * as edits from "./edits";
import { fail, ok } from "./respond";
import type { Actor } from "./trainer";

const dateSchema = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, "Use YYYY-MM-DD")
  .refine((d) => !Number.isNaN(new Date(`${d}T12:00:00.000Z`).getTime()), "Not a real date");

const tempoSchema = z
  .string()
  .max(20)
  .describe(
    'Lifting tempo as "eccentric-isometric-concentric" seconds, e.g. "3-1-1" or "4-0-X". Each part 0–10 or X (explosive). Applied to every planned set.'
  );

const restSchema = z
  .number()
  .int()
  .min(0)
  .max(900)
  .describe(
    "Planned rest in seconds after each set (e.g. 90, 120, 180). In a superset it's the rest after each round. The app's rest timer starts with it automatically. 0 clears it."
  );

const plannedExerciseSchema = z.object({
  name: z.string().min(1).max(100).describe("Exercise name"),
  sets: z.number().int().positive().max(20).optional().describe("Number of planned sets"),
  weightLb: z.number().positive().max(2000).optional().describe("Planned weight in pounds"),
  reps: z.number().int().positive().max(200).optional().describe("Planned reps per set"),
  tempo: tempoSchema.optional(),
  restSeconds: restSchema.optional(),
  superset: z
    .string()
    .max(5)
    .optional()
    .describe(
      'Superset label. Exercises with the same label (e.g. "A") are done back to back with no rest between them, then rest for the round. Give each superset its own label; the longest restSeconds in a superset is used for the round.'
    ),
});

const plannedCardioSchema = z.object({
  activity: z
    .string()
    .min(1)
    .max(60)
    .describe('e.g. "Incline Treadmill", "Treadmill", "Bike", "Rower", "Stairmaster", "Elliptical", "Run", "Walk"'),
  minutes: z.number().positive().max(600).optional().describe("Target time in minutes (steady state)"),
  distanceMi: z.number().positive().max(200).optional().describe("Target distance in miles"),
  inclinePct: z.number().min(-10).max(40).optional().describe("Treadmill incline, percent"),
  speedMph: z.number().min(0).max(30).optional().describe("Treadmill speed, mph"),
  level: z.number().min(0).max(100).optional().describe("Machine level / resistance (bike, rower, stairs)"),
  rounds: z.number().int().min(1).max(100).optional().describe("Intervals: number of work/rest rounds"),
  workSeconds: z.number().int().min(1).max(3600).optional().describe("Intervals: work time per round, seconds"),
  restSeconds: z.number().int().min(0).max(3600).optional().describe("Intervals: rest time per round, seconds"),
  workLevel: z.number().min(0).max(100).optional().describe("Intervals: level or speed during work"),
  restLevel: z.number().min(0).max(100).optional().describe("Intervals: level or speed during rest"),
  notes: z.string().max(500).optional(),
});

export type ActorResolver = () => Promise<Actor>;

export function createServer(getActor: ActorResolver): McpServer {
  async function withTrainer<T>(fn: (actor: Actor) => Promise<T>) {
    try {
      return ok(await fn(await getActor()));
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      return fail(message);
    }
  }

  const server = new McpServer({
    name: "lifesport-workout-tracker",
    version: "1.0.0",
  });

  server.registerTool(
    "list_clients",
    {
      description:
        "List the clients this account can see (a trainer sees their clients; a client sees themselves) with last-session summary. Use before planning or progress questions.",
      inputSchema: z.object({}),
    },
    async () => withTrainer((trainer) => data.listClients(trainer))
  );

  server.registerTool(
    "get_client",
    {
      description: "Get one client’s profile (age, height, body weight).",
      inputSchema: z.object({
        clientId: z.string().describe("Client id from list_clients"),
      }),
    },
    async ({ clientId }) => withTrainer((trainer) => data.getClient(trainer, clientId))
  );

  server.registerTool(
    "list_sessions",
    {
      description: "List recent workout sessions for a client (newest first).",
      inputSchema: z.object({
        clientId: z.string(),
        limit: z
          .number()
          .int()
          .min(1)
          .max(50)
          .optional()
          .describe("Max sessions to return (default 10)"),
      }),
    },
    async ({ clientId, limit }) =>
      withTrainer((trainer) => data.listSessions(trainer, clientId, limit ?? 10))
  );

  server.registerTool(
    "get_session",
    {
      description:
        "Full session detail: exercises and sets (planned vs completed, weights in pounds) for weights workouts, or cardio activities for cardio workouts. Shows the gym and, for a workout moved to the day it was started, the day it was planned for.",
      inputSchema: z.object({
        sessionId: z.string(),
      }),
    },
    async ({ sessionId }) => withTrainer((trainer) => data.getSession(trainer, sessionId))
  );

  server.registerTool(
    "get_progress",
    {
      description:
        "Progress snapshot for a client over 7d / 30d / 90d: total volume and per-exercise PRs (e1RM, best weight). Use for “are they progressing?” questions.",
      inputSchema: z.object({
        clientId: z.string(),
        range: z.enum(["7d", "30d", "90d"]).default("30d"),
      }),
    },
    async ({ clientId, range }) =>
      withTrainer((trainer) => data.getProgress(trainer, clientId, range))
  );

  server.registerTool(
    "list_templates",
    {
      description: "List this trainer’s workout templates (optionally including archived).",
      inputSchema: z.object({
        includeArchived: z.boolean().optional().default(false),
      }),
    },
    async ({ includeArchived }) =>
      withTrainer((trainer) => data.listTemplates(trainer, includeArchived ?? false))
  );

  server.registerTool(
    "get_template",
    {
      description: "Get a template’s exercises and planned sets (weights in pounds).",
      inputSchema: z.object({
        templateId: z.string(),
      }),
    },
    async ({ templateId }) => withTrainer((trainer) => data.getTemplate(trainer, templateId))
  );

  server.registerTool(
    "list_exercise_catalog",
    {
      description:
        "List exercise names to plan with (for consistent naming). Most accounts get the trainer's catalog; an account with its own exercise list gets that list instead.",
      inputSchema: z.object({}),
    },
    async () => withTrainer((trainer) => data.listCatalog(trainer))
  );

  server.registerTool(
    "create_session_from_template",
    {
      description:
        "Create a new workout session for a client by applying one of the trainer’s templates (including planned sets when the template has them).",
      inputSchema: z.object({
        clientId: z.string(),
        templateId: z.string(),
        sessionName: z
          .string()
          .max(100)
          .optional()
          .describe("Override session name (defaults to template name)"),
        date: dateSchema.optional().describe("Session date YYYY-MM-DD (defaults to today UTC)"),
      }),
    },
    async (args) => withTrainer((trainer) => data.createSessionFromTemplate(trainer, args))
  );

  server.registerTool(
    "create_planned_session",
    {
      description:
        'Create a brand-new planned workout for a client. A workout is either weights (exercises with optional planned sets, weight in pounds, plus restSeconds and superset labels so the app runs rest timers on its own) or cardio (type "cardio" with `cardio` activities: steady targets like minutes/distance/incline/speed/level, or intervals as rounds × work/rest seconds) — never both. Prefer names from list_exercise_catalog. Does not start or finish the workout — the athlete runs it in the app.',
      inputSchema: z.object({
        clientId: z.string(),
        sessionName: z.string().min(1).max(100),
        date: dateSchema.optional().describe("YYYY-MM-DD"),
        notes: z.string().max(2000).optional(),
        warmup: z
          .array(z.string().min(1).max(200))
          .max(30)
          .optional()
          .describe(
            "Warmup checklist, one item per entry (e.g. \"Incline treadmill walk 3 min\", \"RDL warm-up 95 lb × 8\"). Shown above the exercises and checked off in the app; never counted as sets. Put warmups here, not in notes."
          ),
        type: z.enum(["weights", "cardio"]).optional().describe('Default "weights"'),
        exercises: z.array(plannedExerciseSchema).max(30).optional().describe("Weights workouts: at least one"),
        cardio: z.array(plannedCardioSchema).max(10).optional().describe('Cardio workouts (type "cardio"): at least one'),
      }),
    },
    async (args) => withTrainer((trainer) => data.createPlannedSession(trainer, args))
  );

  server.registerTool(
    "update_session",
    {
      description:
        "Rename a workout, move it to another date, or change its notes. Only works on workouts that are not finished (finished workouts are locked). Returns a changeId you can pass to undo_ai_change.",
      inputSchema: z.object({
        sessionId: z.string(),
        name: z.string().min(1).max(100).optional(),
        date: dateSchema.optional().describe("YYYY-MM-DD"),
        notes: z.string().max(2000).optional().describe("Replaces the notes. Empty string clears them."),
      }),
    },
    async (args) => withTrainer((actor) => edits.updateSession(actor, args))
  );

  server.registerTool(
    "set_session_warmup",
    {
      description:
        "Replace a workout's warmup checklist (one item per entry; empty list clears it). Warmup items are shown above the exercises, checked off during the workout, and never counted as sets, volume or PRs. Items whose text is unchanged keep their checked-off state. Only works on workouts that are not finished. Returns a changeId you can pass to undo_ai_change.",
      inputSchema: z.object({
        sessionId: z.string(),
        items: z.array(z.string().min(1).max(200)).max(30),
      }),
    },
    async (args) => withTrainer((actor) => edits.setSessionWarmup(actor, args))
  );

  server.registerTool(
    "update_set",
    {
      description:
        "Change the planned weight (pounds), reps and/or tempo of one planned set. Only works on sets that have not been performed, in workouts that are not finished. Get set ids from get_session. Returns a changeId you can pass to undo_ai_change.",
      inputSchema: z.object({
        setId: z.string(),
        weightLb: z.number().positive().max(2000).optional(),
        reps: z.number().int().positive().max(200).optional(),
        tempo: z
          .string()
          .max(20)
          .optional()
          .describe('New tempo, e.g. "3-1-1" (eccentric-isometric-concentric, 0–10 or X). Empty string removes it.'),
      }),
    },
    async (args) => withTrainer((actor) => edits.updateSet(actor, args))
  );

  server.registerTool(
    "add_exercise_to_session",
    {
      description:
        "Add one exercise (with optional planned sets) to the end of a workout that is not finished. Prefer catalog names from list_exercise_catalog. Returns a changeId you can pass to undo_ai_change.",
      inputSchema: z.object({
        sessionId: z.string(),
        name: z.string().min(1).max(100),
        sets: z.number().int().positive().max(20).optional(),
        weightLb: z.number().positive().max(2000).optional(),
        reps: z.number().int().positive().max(200).optional(),
        tempo: tempoSchema.optional(),
        restSeconds: restSchema.optional(),
        supersetWith: z
          .string()
          .optional()
          .describe("Exercise id (from get_session) to put the new exercise in a superset with."),
      }),
    },
    async (args) => withTrainer((actor) => edits.addExerciseToSession(actor, args))
  );

  server.registerTool(
    "update_exercise",
    {
      description:
        "Change an exercise's planned rest and/or superset in a workout that is not finished. In a superset the rest is the rest after each round and is kept the same on every exercise in it. Get exercise ids from get_session. Returns a changeId you can pass to undo_ai_change.",
      inputSchema: z.object({
        exerciseId: z.string(),
        restSeconds: restSchema.optional(),
        supersetWith: z
          .string()
          .optional()
          .describe('Exercise id to superset this one with, or "" to take it out of its superset.'),
      }),
    },
    async (args) => withTrainer((actor) => edits.updateExercise(actor, args))
  );

  server.registerTool(
    "list_ai_changes",
    {
      description:
        "List recent changes made through this AI connection, newest first, with the before/after values and whether each can be undone.",
      inputSchema: z.object({
        limit: z.number().int().min(1).max(50).optional().describe("Default 10"),
      }),
    },
    async ({ limit }) => withTrainer((actor) => edits.listChanges(actor, limit ?? 10))
  );

  server.registerTool(
    "undo_ai_change",
    {
      description:
        "Undo one AI edit by its changeId (from list_ai_changes or the edit's result). Refuses if the item was changed again since, or if the workout is now finished. Creating a workout cannot be undone here.",
      inputSchema: z.object({ changeId: z.string() }),
    },
    async ({ changeId }) => withTrainer((actor) => edits.undoChange(actor, changeId))
  );

  server.registerPrompt(
    "plan_next_workout",
    {
      description:
        "Guide for planning the next workout from recent sessions and progress (uses MCP tools).",
      argsSchema: {
        clientName: z.string().describe("Client name to look up via list_clients"),
        focus: z
          .string()
          .optional()
          .describe("Optional focus, e.g. upper body, deload, strength"),
      },
    },
    async ({ clientName, focus }) => ({
      messages: [
        {
          role: "user" as const,
          content: {
            type: "text" as const,
            text: [
              `Plan the next workout for client "${clientName}".`,
              focus ? `Focus: ${focus}.` : "",
              "Steps:",
              "1) list_clients and resolve the client id by name",
              "2) list_sessions (limit 5) and get_session on the most relevant recent workouts",
              "3) get_progress for 30d",
              "4) list_templates and list_exercise_catalog for naming consistency",
              "5) Propose a plan, then call create_planned_session OR create_session_from_template after confirming intent",
              "Keep weights in pounds. Prefer progressive overload when PRs/volume support it; deload if recent volume is high and sessions look fatigued.",
            ]
              .filter(Boolean)
              .join("\n"),
          },
        },
      ],
    })
  );

  return server;
}
