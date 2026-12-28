/**
 * Decides solver queries with z3 (WebAssembly). The script is parsed synchronously
 * (`Solver.fromString`); only the solve runs on z3's worker thread. Passing the whole script to the
 * async `eval_smtlib2_string` corrupted the text under CPU load ("unknown constant basal-"), so
 * never send a string across that boundary.
 */
import { init } from 'z3-solver'
import type { Scalar } from '../../packages/legal-rules/src/contract'
import { readWitness, type SolverQuery } from '../../src/lib/legal/solverChecks'

export type Answer = SolverQuery & {
  answer: 'sat' | 'unsat' | 'unknown'
  witness?: Record<string, Scalar>
  reason?: string
}

let z3: Awaited<ReturnType<typeof init>> | undefined

export async function decide(queries: SolverQuery[]): Promise<Answer[]> {
  z3 ??= await init()
  const ctx = new z3.Context('pgmaps')
  const answers: Answer[] = []
  // Dated releases often repeat the exact constraints. Reuse a decision only within this run,
  // including the symbol-to-choice mapping in the key. Replay each release separately.
  const solved = new Map<string, Pick<Answer, 'answer' | 'witness'>>()
  for (const q of queries) {
    const key = JSON.stringify([q.smt.replace(/^;.*$/gm, ''), q.symbols])
    const prior = solved.get(key)
    if (prior) {
      answers.push({ ...q, ...prior })
      continue
    }
    const solver = new ctx.Solver()
    // fromString takes declarations and assertions; the commands are the solver's to run.
    solver.fromString(q.smt.replace(/^\((?:check-sat|set-logic [^)]*)\)\s*$/gm, ''))
    const answer = await solver.check()
    let witness: Record<string, Scalar> | undefined
    if (answer === 'sat' && q.symbols.length) {
      const model = solver.model()
      const value = (s: SolverQuery['symbols'][number]) =>
        model.eval(s.type === 'number' ? ctx.Real.const(s.symbol) : ctx.Bool.const(s.symbol), true).sexpr()
      witness = readWitness(`(${q.symbols.map((s) => `(${s.symbol} ${value(s)})`).join(' ')})`, q.symbols)
    }
    if (answer !== 'unknown') solved.set(key, { answer, witness })
    answers.push({
      ...q,
      answer,
      ...(answer === 'unknown' ? { reason: solver.reasonUnknown() } : {}),
      ...(witness ? { witness } : {}),
    })
    solver.release()
  }
  return answers
}
