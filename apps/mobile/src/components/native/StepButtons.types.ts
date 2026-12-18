export type StepButtonsProps = {
  /** At the first step there is nothing to go back to. */
  first: boolean
  /** At the last, going on ends the trip. */
  last: boolean
  onPrevious(): void
  onNext(): void
}
export const stepNames = { previous: 'Previous step', next: 'Next step', done: 'Finish directions' } as const
