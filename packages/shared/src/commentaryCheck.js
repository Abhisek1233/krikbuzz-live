import { MAX_COMMENTARY_LENGTH } from './constants.js';

/**
 * Generates a factual, scorer-voice commentary template directly from ball data.
 * Never invents numbers or player names.
 * @param {import('./schemas.js').BallMessage} ball
 * @returns {string}
 */
export function templateCommentary(ball) {
  const { batter, bowler, runs, extraType, wicket } = ball;

  if (wicket) {
    if (wicket.kind === 'bowled') {
      return `Wicket. ${bowler} bowls ${wicket.batter}.`;
    }
    if (wicket.kind === 'caught') {
      const fielderPart = wicket.fielder ? ` to ${wicket.fielder}` : '';
      return `Wicket. ${wicket.batter} caught${fielderPart} off ${bowler}.`;
    }
    if (wicket.kind === 'lbw') {
      return `Wicket. ${wicket.batter} trapped lbw by ${bowler}.`;
    }
    if (wicket.kind === 'stumped') {
      return `Wicket. ${wicket.batter} stumped off ${bowler}.`;
    }
    return `Wicket. ${wicket.batter} run out.`;
  }

  if (extraType === 'wide') {
    return runs.extra > 1
      ? `${runs.extra} wides from ${bowler}; ball to be re-bowled.`
      : `Wide from ${bowler}; ball to be re-bowled.`;
  }

  if (extraType === 'noball') {
    return runs.bat > 0
      ? `No-ball from ${bowler}, ${batter} takes ${runs.bat} off the bat.`
      : `No-ball from ${bowler}; ball to be re-bowled.`;
  }

  if (extraType === 'bye') {
    return `${runs.extra} ${runs.extra === 1 ? 'bye' : 'byes'} taken off ${bowler}.`;
  }

  if (extraType === 'legbye') {
    return `${runs.extra} leg ${runs.extra === 1 ? 'bye' : 'byes'} taken off ${bowler}.`;
  }

  if (runs.bat === 6) {
    return `Six. ${batter} clears the rope off ${bowler}.`;
  }
  if (runs.bat === 4) {
    return `Four. ${batter} finds the boundary off ${bowler}.`;
  }
  if (runs.bat === 0) {
    return `Dot ball. ${bowler} keeps ${batter} quiet.`;
  }
  if (runs.bat === 1) {
    return `Single taken by ${batter} off ${bowler}.`;
  }
  return `${runs.bat} runs for ${batter} off ${bowler}.`;
}

/**
 * Validates an LLM-generated commentary line against the actual ball data.
 * Rejects lines that are too long, contain any number not in the ball data,
 * or mention another player's surname from the squads.
 *
 * @param {string} rawText
 * @param {import('./schemas.js').BallMessage} ball
 * @param {string[]} [allPlayers]
 * @returns {{ ok: boolean, text: string, reason?: string }}
 */
export function validateCommentaryLine(rawText, ball, allPlayers = []) {
  if (typeof rawText !== 'string') {
    return { ok: false, text: '', reason: 'not_string' };
  }
  const text = rawText.trim().replace(/\s+/g, ' ');
  if (text.length < 6 || text.length > MAX_COMMENTARY_LENGTH) {
    return { ok: false, text, reason: 'invalid_length' };
  }

  // Allowed numbers are strictly those present on the ball record
  const allowedNumbers = new Set([
    String(ball.runs.bat),
    String(ball.runs.extra),
    String(ball.runs.bat + ball.runs.extra),
    String(ball.over),
    String(ball.ball),
    String(ball.score.runs),
    String(ball.score.wickets),
    String(ball.score.legalBalls),
    `${Math.floor(ball.score.legalBalls / 6)}.${ball.score.legalBalls % 6}`,
  ]);

  const foundNumbers = text.match(/\d+(?:\.\d+)?/g) ?? [];
  for (const num of foundNumbers) {
    if (!allowedNumbers.has(num)) {
      return { ok: false, text, reason: `unexpected_number:${num}` };
    }
  }

  // Reject player names/surnames that are not part of this ball
  const allowedNames = new Set(
    [ball.batter, ball.bowler, ball.wicket?.batter, ball.wicket?.fielder].filter(Boolean)
  );
  const allowedSurnames = new Set(
    Array.from(allowedNames).map((name) => name.split(' ').at(-1).toLowerCase())
  );

  for (const player of allPlayers) {
    if (allowedNames.has(player)) continue;
    const surname = player.split(' ').at(-1);
    if (surname.length < 3) continue;
    if (allowedSurnames.has(surname.toLowerCase())) continue;
    const pattern = new RegExp(`\\b${escapeRegex(surname)}\\b`, 'i');
    if (pattern.test(text)) {
      return { ok: false, text, reason: `unexpected_player:${surname}` };
    }
  }

  return { ok: true, text };
}

function escapeRegex(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}
