// Compatibility entry point. Generic implementations live in the toolkit; the
// select field is PG Maps' own, built on the styled dropdown rather than a
// native <select>. `FormField`, `NumberField` and `NullableNumberField` are
// wrapped here only to put a `hintAction` beside its label's text (see
// `FieldLabelRow`); without one they are the toolkit's own, unchanged.
import { cloneElement, isValidElement, useId, type ReactNode } from 'react'
import {
  FORM_INPUT_CLASS,
  FormField as ToolkitFormField,
  NativeSelect,
  NullableNumberField as ToolkitNullableNumberField,
  NumberField as ToolkitNumberField,
  type FormFieldProps,
  type NullableNumberFieldProps,
  type NumberFieldProps,
} from '@pgmaps/geo-toolkit/ui/form-field'
import { cn } from '@/lib/utils'
import { StyledSelect, type StyledSelectProps } from './styled-select'

export { CheckboxField, FORM_INPUT_CLASS } from '@pgmaps/geo-toolkit/ui/form-field'
/** `FORM_INPUT_CLASS` at the height of a `Button size="sm"` (36 px), for a field in a row with buttons. */
export const FORM_ROW_INPUT_CLASS = `${FORM_INPUT_CLASS} h-9 py-0`
export type {
  CheckboxFieldProps,
  FormFieldProps,
  NumberFieldProps,
  NullableNumberFieldProps,
} from '@pgmaps/geo-toolkit/ui/form-field'
export { StyledSelect } from './styled-select'
export type { StyledSelectChangeEvent, StyledSelectProps } from './styled-select'

/**
 * Props that draw a `NumberField`'s unit inside its box, at the right edge, rather than beside it:
 * `<NumberField unit="°" {...unitInside()} />`. The box keeps its full column width, so a unit field lines up with
 * the selects round it. The browser's spinner is hidden, because it would sit under the unit; the arrow keys still
 * step. Pass the input's own classes when it does not use `FORM_INPUT_CLASS`, and `wide` for a unit longer than
 * two or three characters ("km/h").
 */
export function unitInside(inputClassName: string = FORM_INPUT_CLASS, { wide = false }: { wide?: boolean } = {}) {
  return {
    rowClassName: 'relative',
    inputClassName: cn(
      inputClassName,
      wide ? 'pr-10' : 'pr-7',
      '[appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none',
    ),
    unitClassName: 'pointer-events-none absolute inset-y-0 right-2 flex items-center',
  }
}

function descriptionIds(...values: (string | undefined)[]) {
  return [...new Set(values.flatMap((value) => value?.split(/\s+/).filter(Boolean) ?? []))].join(' ') || undefined
}

/** The column a field's label and control stand in: the toolkit's label classes, on a box that is not the label. */
const FIELD_COLUMN_CLASS = 'flex min-w-0 flex-col gap-1 text-xs text-muted-foreground'

/**
 * A field's label line with its help action (an `InfoTip`) right after the label's text, centred on the line. The
 * action sits outside the label element, so it never becomes part of the control's name, and its 20 px button is
 * held to the 16 px line, so a field with an (i) lines up with its neighbours in a row of fields.
 */
function FieldLabelRow({ children, action }: { children: ReactNode; action: ReactNode }) {
  return (
    <span className="flex min-w-0 items-center gap-1" data-field-label-row="">
      {children}
      <span className="-my-0.5 inline-flex shrink-0" data-field-hint-action="">
        {action}
      </span>
    </span>
  )
}

/**
 * The toolkit's `FormField`, with a `hintAction` beside its label's text rather than at the field's right edge (the
 * toolkit places it after the label and leaves its placement to the caller). Without a `hintAction`, or with
 * `hideLabel`, it is the toolkit's field exactly.
 *
 * With one, the label becomes `<label for>` the control: the control's id is `htmlFor`, or a direct native input's
 * own (given one if it has none). A compound control with neither keeps its wrapping label, whose text is then for
 * screen readers only, and the visible label beside the action is hidden from them, so the name never changes.
 */
export function FormField(props: FormFieldProps) {
  if (props.hintAction == null || props.hideLabel) return <ToolkitFormField {...props} />
  return <InlineHintFormField {...props} />
}

function InlineHintFormField({
  label,
  children,
  hint,
  description,
  error,
  group = false,
  htmlFor,
  className,
  labelClassName,
  contentClassName,
  descriptionClassName,
  descriptionId,
  hintAction,
}: FormFieldProps) {
  const generated = useId()
  const help = error ?? description ?? hint
  const helpId = descriptionId ?? `${generated}-description`
  const labelId = `${generated}-label`
  // As the toolkit does: a native direct child is associated here; a compound field passes htmlFor/descriptionId.
  const directInput =
    isValidElement<{ id?: string; 'aria-describedby'?: string; 'aria-invalid'?: boolean }>(children) &&
    ((typeof children.type === 'string' && ['input', 'select', 'textarea'].includes(children.type)) ||
      children.type === NativeSelect)
  const inputId = htmlFor ?? (directInput ? (children.props.id ?? generated) : undefined)
  const content = directInput
    ? cloneElement(children, {
        id: inputId,
        'aria-describedby': descriptionIds(children.props['aria-describedby'], help != null ? helpId : undefined),
        'aria-invalid': error ? true : children.props['aria-invalid'],
      })
    : children
  let column: ReactNode
  if (group)
    column = (
      <div
        className={cn(FIELD_COLUMN_CLASS, contentClassName)}
        role="group"
        aria-labelledby={labelId}
        aria-describedby={help != null ? helpId : undefined}
      >
        <FieldLabelRow action={hintAction}>
          <span id={labelId} className={cn('min-w-0', labelClassName)}>
            {label}
          </span>
        </FieldLabelRow>
        {content}
      </div>
    )
  else if (inputId !== undefined)
    column = (
      <div className={cn(FIELD_COLUMN_CLASS, contentClassName)}>
        <FieldLabelRow action={hintAction}>
          <label htmlFor={inputId} className={cn('min-w-0', labelClassName)}>
            {label}
          </label>
        </FieldLabelRow>
        {content}
      </div>
    )
  else
    column = (
      <div className={cn(FIELD_COLUMN_CLASS, contentClassName)}>
        <FieldLabelRow action={hintAction}>
          <span aria-hidden="true" className={cn('min-w-0', labelClassName)}>
            {label}
          </span>
        </FieldLabelRow>
        <label className="flex min-w-0 flex-col">
          <span className="sr-only">{label}</span>
          {content}
        </label>
      </div>
    )
  return (
    <div className={cn('relative min-w-0', className)}>
      {column}
      {help != null && (
        <span
          id={helpId}
          className={cn(
            'mt-1 block text-xs leading-4',
            error ? 'text-destructive' : 'text-muted-foreground',
            descriptionClassName,
          )}
          role={error ? 'alert' : undefined}
        >
          {help}
        </span>
      )}
    </div>
  )
}

type NumericHintProps = Pick<
  NumberFieldProps,
  | 'id'
  | 'label'
  | 'hintAction'
  | 'fieldClassName'
  | 'labelClassName'
  | 'contentClassName'
  | 'aria-label'
  | 'aria-labelledby'
>

/**
 * A number field's label line with its `hintAction` (`FieldLabelRow`). The toolkit's field draws the box, its unit and
 * its help under a label kept for screen readers (`hideLabel`), and the box is named by the visible label
 * (`aria-labelledby`) unless the caller names it.
 */
function NumericHintFrame({
  id,
  label,
  hintAction,
  fieldClassName,
  labelClassName,
  contentClassName,
  'aria-label': ariaLabel,
  'aria-labelledby': ariaLabelledBy,
  children,
}: NumericHintProps & {
  children: (named: { id: string; hideLabel: true; 'aria-labelledby'?: string }) => ReactNode
}) {
  const generated = useId()
  const inputId = id ?? generated
  const labelId = `${inputId}-label`
  return (
    <div className={cn('relative min-w-0', fieldClassName)}>
      <div className={cn(FIELD_COLUMN_CLASS, contentClassName)}>
        <FieldLabelRow action={hintAction}>
          <label id={labelId} htmlFor={inputId} className={cn('min-w-0', labelClassName)}>
            {label}
          </label>
        </FieldLabelRow>
        {children({
          id: inputId,
          hideLabel: true,
          'aria-labelledby': ariaLabelledBy ?? (ariaLabel ? undefined : labelId),
        })}
      </div>
    </div>
  )
}

/** A number field's props less what `NumericHintFrame` draws itself. */
function fieldOnly<P extends NumericHintProps>(props: P): P {
  const field = { ...props }
  delete field.hintAction
  delete field.fieldClassName
  delete field.labelClassName
  delete field.contentClassName
  return field
}

/** The toolkit's `NumberField`, with a `hintAction` beside its label's text (`FormField`, above). */
export function NumberField(props: NumberFieldProps) {
  if (props.hintAction == null || props.hideLabel) return <ToolkitNumberField {...props} />
  const field = fieldOnly(props)
  return <NumericHintFrame {...props}>{(named) => <ToolkitNumberField {...field} {...named} />}</NumericHintFrame>
}

/** The toolkit's `NullableNumberField`, with a `hintAction` beside its label's text (`FormField`, above). */
export function NullableNumberField(props: NullableNumberFieldProps) {
  if (props.hintAction == null || props.hideLabel) return <ToolkitNullableNumberField {...props} />
  const field = fieldOnly(props)
  return (
    <NumericHintFrame {...props}>{(named) => <ToolkitNullableNumberField {...field} {...named} />}</NumericHintFrame>
  )
}

export type SelectFieldProps = Omit<StyledSelectProps, 'contentClassName'> &
  Omit<FormFieldProps, 'children' | 'htmlFor' | 'className'> & {
    fieldClassName?: string
    /** Classes for the dropdown's menu (`contentClassName` styles the label, as on `FormField`). */
    menuClassName?: string
    /** `<option>` and `<optgroup>` elements, or pass `options`. A component here is never read. */
    children?: ReactNode
  }

/** A labelled dropdown: `FormField` around the shared `StyledSelect`. */
export function SelectField({
  label,
  hint,
  description,
  error,
  hideLabel,
  group,
  labelClassName,
  contentClassName,
  descriptionClassName,
  descriptionId,
  hintAction,
  fieldClassName,
  menuClassName,
  id,
  children,
  ...props
}: SelectFieldProps) {
  const generated = useId()
  const inputId = id ?? generated
  const helpId = descriptionId ?? `${inputId}-description`
  return (
    <FormField
      label={label}
      htmlFor={inputId}
      hint={hint}
      description={description}
      error={error}
      hideLabel={hideLabel}
      group={group}
      labelClassName={labelClassName}
      contentClassName={contentClassName}
      descriptionClassName={descriptionClassName}
      descriptionId={helpId}
      hintAction={hintAction}
      className={fieldClassName}
    >
      <StyledSelect
        {...props}
        id={inputId}
        contentClassName={menuClassName}
        aria-invalid={error ? true : props['aria-invalid']}
        aria-describedby={descriptionIds(
          props['aria-describedby'],
          (error ?? description ?? hint) != null ? helpId : undefined,
        )}
      >
        {children}
      </StyledSelect>
    </FormField>
  )
}
