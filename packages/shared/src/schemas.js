import { z } from 'zod';
import {
  ALLOWED_EXTRA_TYPES,
  ASK_INTENTS,
  PREDICTION_BUCKETS,
  WICKET_KINDS,
} from './constants.js';

/**
 * @typedef {'0-5' | '6-10' | '11+'} PredictionBucket
 * @typedef {'wide' | 'noball' | 'bye' | 'legbye' | null} ExtraType
 * @typedef {{ kind: 'bowled' | 'caught' | 'lbw' | 'stumped' | 'runout', batter: string, fielder?: string | null }} WicketInfo
 * @typedef {{ bat: number, extra: number }} BallRuns
 * @typedef {{ runs: number, wickets: number, legalBalls: number }} ScoreSnapshot
 * @typedef {{
 *   type: 'ball',
 *   matchId: string,
 *   seq: number,
 *   cycle: number,
 *   innings: number,
 *   over: number,
 *   ball: number,
 *   batter: string,
 *   bowler: string,
 *   runs: BallRuns,
 *   extraType: ExtraType,
 *   wicket: WicketInfo | null,
 *   score: ScoreSnapshot,
 *   ts: number,
 *   commentary?: string | null
 * }} BallMessage
 */

export const signupSchema = z.object({
  email: z.string().trim().toLowerCase().email('Enter a valid email address'),
  password: z.string().min(6, 'Password must be at least 6 characters').max(128),
  name: z.string().trim().min(2, 'Name must be at least 2 characters').max(60),
});

export const loginSchema = z.object({
  email: z.string().trim().toLowerCase().email('Enter a valid email address'),
  password: z.string().min(1, 'Password is required').max(128),
});

export const wicketSchema = z.object({
  kind: z.enum(WICKET_KINDS),
  batter: z.string().min(1),
  fielder: z.string().nullable().optional(),
});

export const ballMessageSchema = z.object({
  type: z.literal('ball'),
  matchId: z.string().min(1),
  seq: z.number().int().positive(),
  cycle: z.number().int().positive(),
  innings: z.number().int().min(1).max(2),
  over: z.number().int().min(1),
  ball: z.number().int().min(0),
  batter: z.string().min(1),
  bowler: z.string().min(1),
  runs: z.object({
    bat: z.number().int().min(0).max(6),
    extra: z.number().int().min(0).max(6),
  }),
  extraType: z.enum(ALLOWED_EXTRA_TYPES).nullable(),
  wicket: wicketSchema.nullable(),
  score: z.object({
    runs: z.number().int().min(0),
    wickets: z.number().int().min(0).max(10),
    legalBalls: z.number().int().min(0),
  }),
  ts: z.number().int().positive(),
  commentary: z.string().nullable().optional(),
});

export const predictionInputSchema = z.object({
  bucket: z.enum(PREDICTION_BUCKETS),
  innings: z.number().int().min(1).max(2).optional(),
  over: z.number().int().min(1).optional(),
});

export const chatInputSchema = z
  .object({
    text: z.string().trim().min(1, 'Write a message first').max(280, 'Message must be 280 characters or fewer').optional(),
    body: z.string().trim().min(1, 'Write a message first').max(280, 'Message must be 280 characters or fewer').optional(),
  })
  .refine((data) => Boolean(data.text || data.body), {
    message: 'Write a message first',
    path: ['text'],
  })
  .transform((data) => ({
    text: data.text ?? data.body,
    body: data.text ?? data.body,
  }));

export const askInputSchema = z.object({
  question: z
    .string()
    .trim()
    .min(2, 'Ask a question about the match')
    .max(240, 'Question must be 240 characters or fewer'),
});

export const askIntentSchema = z.object({
  intent: z.enum(ASK_INTENTS),
  player: z.string().trim().nullable().optional(),
  innings: z.number().int().min(1).max(2).nullable().optional(),
});

export const simulateInputSchema = z
  .object({
    outcome: z
      .enum(['dot', '1', '2', '3', '4', '6', 'wide', 'noball', 'bye', 'legbye', 'wicket', 'runout'])
      .optional(),
  })
  .optional();

export const pushSubscriptionSchema = z.object({
  endpoint: z.string().url(),
  keys: z.object({
    p256dh: z.string().min(1),
    auth: z.string().min(1),
  }),
});
