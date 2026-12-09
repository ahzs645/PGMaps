/**
 * Props that make an element inert while `on`, under React 18 and React 19 alike: React 18 writes
 * `inert` only as a string and React 19 only as a boolean, each dropping the other form with
 * nothing but a console warning. The rule is the toolkit's, so its dialogs and the app's panels
 * share one copy.
 */
export { inertProps } from '@pgmaps/geo-toolkit/ui/inert-props'
