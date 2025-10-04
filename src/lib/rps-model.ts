export const ROCK = 0, PAPER = 1, SCISSORS = 2;
export const ACTION_NAMES = ["ROCK","PAPER","SCISSORS"];
export const START_STATE = 3;

export type QTable = number[][]; // 4 x 3

export function judge(agent: number, human: number): number {
  if (agent === human) return 0;
  if ((agent===ROCK && human===SCISSORS) ||
      (agent===PAPER && human===ROCK)   ||
      (agent===SCISSORS && human===PAPER)) return +1;
  return -1;
}

export function argmax(arr: number[]): number {
  let best = 0, val = -Infinity;
  for (let i = 0; i < arr.length; i++) if (arr[i] > val) { val = arr[i]; best = i; }
  return best;
}

export function selectActionGreedy(q: QTable, prevOppState: number): number {
  return argmax(q[prevOppState]);
}

export function qUpdate(
  q: QTable, s: number, a: number, r: number, sNext: number,
  alpha = 0.2, gamma = 0.9
) {
  const bestNext = Math.max(...q[sNext]);
  const tdTarget = r + gamma * bestNext;
  q[s][a] = q[s][a] + alpha * (tdTarget - q[s][a]);
}
