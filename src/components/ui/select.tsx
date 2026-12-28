'use client'

import * as React from 'react'
import * as PopoverPrimitive from '@radix-ui/react-popover'
import * as SelectPrimitive from '@radix-ui/react-select'
import { Check, ChevronDown, ChevronUp } from 'lucide-react'

import { SearchResultList, useSearchCombobox } from '@/components/ui/search-combobox'
import { useWorkspaceThemeClass } from '@/components/ui/workspace-theme'
import { cn } from '@/lib/utils'
import { usePanelPortalContainer } from '@pgmaps/geo-toolkit/ui/panel-portal'

const Select = SelectPrimitive.Root

const SelectGroup = SelectPrimitive.Group

const SelectValue = SelectPrimitive.Value

const SelectTrigger = React.forwardRef<
  React.ElementRef<typeof SelectPrimitive.Trigger>,
  React.ComponentPropsWithoutRef<typeof SelectPrimitive.Trigger>
>(({ className, children, ...props }, ref) => (
  <SelectPrimitive.Trigger
    ref={ref}
    className={cn(
      'flex h-9 w-full items-center justify-between whitespace-nowrap rounded-md border border-input bg-transparent px-3 py-2 text-sm shadow-sm ring-offset-background data-[placeholder]:text-muted-foreground focus:outline-none focus:ring-1 focus:ring-ring disabled:cursor-not-allowed disabled:opacity-50 [&>span]:line-clamp-1',
      className,
    )}
    {...props}
  >
    {children}
    <SelectPrimitive.Icon asChild>
      <ChevronDown className="h-4 w-4 opacity-50" />
    </SelectPrimitive.Icon>
  </SelectPrimitive.Trigger>
))
SelectTrigger.displayName = SelectPrimitive.Trigger.displayName

const SelectScrollUpButton = React.forwardRef<
  React.ElementRef<typeof SelectPrimitive.ScrollUpButton>,
  React.ComponentPropsWithoutRef<typeof SelectPrimitive.ScrollUpButton>
>(({ className, ...props }, ref) => (
  <SelectPrimitive.ScrollUpButton
    ref={ref}
    className={cn('flex cursor-default items-center justify-center py-1', className)}
    {...props}
  >
    <ChevronUp className="h-4 w-4" />
  </SelectPrimitive.ScrollUpButton>
))
SelectScrollUpButton.displayName = SelectPrimitive.ScrollUpButton.displayName

const SelectScrollDownButton = React.forwardRef<
  React.ElementRef<typeof SelectPrimitive.ScrollDownButton>,
  React.ComponentPropsWithoutRef<typeof SelectPrimitive.ScrollDownButton>
>(({ className, ...props }, ref) => (
  <SelectPrimitive.ScrollDownButton
    ref={ref}
    className={cn('flex cursor-default items-center justify-center py-1', className)}
    {...props}
  >
    <ChevronDown className="h-4 w-4" />
  </SelectPrimitive.ScrollDownButton>
))
SelectScrollDownButton.displayName = SelectPrimitive.ScrollDownButton.displayName

const SelectContent = React.forwardRef<
  React.ElementRef<typeof SelectPrimitive.Content>,
  React.ComponentPropsWithoutRef<typeof SelectPrimitive.Content>
>(({ className, children, position = 'popper', ...props }, ref) => (
  // A panel open in its own window keeps its list in that window (`PanelPortalProvider`).
  <SelectPrimitive.Portal container={usePanelPortalContainer() ?? undefined}>
    <SelectPrimitive.Content
      ref={ref}
      data-floating-layer=""
      className={cn(
        'relative z-menu max-h-[--radix-select-content-available-height] min-w-[8rem] overflow-y-auto overflow-x-hidden rounded-md border bg-popover text-popover-foreground shadow-md data-[state=open]:animate-in data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=open]:fade-in-0 data-[state=closed]:zoom-out-95 data-[state=open]:zoom-in-95 data-[side=bottom]:slide-in-from-top-2 data-[side=left]:slide-in-from-right-2 data-[side=right]:slide-in-from-left-2 data-[side=top]:slide-in-from-bottom-2 origin-[--radix-select-content-transform-origin]',
        position === 'popper' &&
          'data-[side=bottom]:translate-y-1 data-[side=left]:-translate-x-1 data-[side=right]:translate-x-1 data-[side=top]:-translate-y-1',
        useWorkspaceThemeClass(),
        className,
      )}
      position={position}
      {...props}
    >
      <SelectScrollUpButton />
      <SelectPrimitive.Viewport
        className={cn(
          'p-1',
          position === 'popper' &&
            'h-[var(--radix-select-trigger-height)] w-full min-w-[var(--radix-select-trigger-width)]',
        )}
      >
        {children}
      </SelectPrimitive.Viewport>
      <SelectScrollDownButton />
    </SelectPrimitive.Content>
  </SelectPrimitive.Portal>
))
SelectContent.displayName = SelectPrimitive.Content.displayName

const SelectLabel = React.forwardRef<
  React.ElementRef<typeof SelectPrimitive.Label>,
  React.ComponentPropsWithoutRef<typeof SelectPrimitive.Label>
>(({ className, ...props }, ref) => (
  <SelectPrimitive.Label ref={ref} className={cn('px-2 py-1.5 text-sm font-semibold', className)} {...props} />
))
SelectLabel.displayName = SelectPrimitive.Label.displayName

const SelectItem = React.forwardRef<
  React.ElementRef<typeof SelectPrimitive.Item>,
  React.ComponentPropsWithoutRef<typeof SelectPrimitive.Item>
>(({ className, children, ...props }, ref) => (
  <SelectPrimitive.Item
    ref={ref}
    className={cn(
      'relative flex w-full cursor-default select-none items-center rounded-sm py-1.5 pl-2 pr-8 text-sm outline-none focus:bg-accent focus:text-accent-foreground data-[disabled]:pointer-events-none data-[disabled]:opacity-50',
      className,
    )}
    {...props}
  >
    <span className="absolute right-2 flex h-3.5 w-3.5 items-center justify-center">
      <SelectPrimitive.ItemIndicator>
        <Check className="h-4 w-4" />
      </SelectPrimitive.ItemIndicator>
    </span>
    <SelectPrimitive.ItemText>{children}</SelectPrimitive.ItemText>
  </SelectPrimitive.Item>
))
SelectItem.displayName = SelectPrimitive.Item.displayName

const SelectSeparator = React.forwardRef<
  React.ElementRef<typeof SelectPrimitive.Separator>,
  React.ComponentPropsWithoutRef<typeof SelectPrimitive.Separator>
>(({ className, ...props }, ref) => (
  <SelectPrimitive.Separator ref={ref} className={cn('-mx-1 my-1 h-px bg-muted', className)} {...props} />
))
SelectSeparator.displayName = SelectPrimitive.Separator.displayName

type SelectOption = {
  value: string
  /** Options sharing a group label sit under that heading, in the order given. */
  group?: string
  label: React.ReactNode
  selectedLabel?: React.ReactNode
  disabled?: boolean
  title?: string
  /** Text a searchable select matches; defaults to the label when it is a string. */
  searchText?: string
}

type AppSelectProps = {
  value: string
  onValueChange: (value: string) => void
  options: SelectOption[]
  placeholder?: string
  className?: string
  triggerClassName?: string
  contentClassName?: string
  triggerAriaLabel?: string
  id?: string
  disabled?: boolean
  /** Adds a filter box: the menu becomes a combobox, for lists too long to scan. */
  searchable?: boolean
  searchPlaceholder?: string
  /** The trigger button, e.g. for a pane's initial focus. */
  triggerRef?: React.Ref<HTMLButtonElement>
  /**
   * The trigger takes its look from `triggerClassName` alone (no border, height or padding of its own),
   * for a dropdown replacing a native select whose classes already style it.
   */
  plainTrigger?: boolean
  /** The trigger's other ARIA wiring, as a native select would carry it. */
  triggerAriaLabelledBy?: string
  triggerAriaDescribedBy?: string
  triggerAriaInvalid?: React.AriaAttributes['aria-invalid']
  triggerTitle?: string
  /** The trigger's `data-tutorial-id`, when a live lesson points at this dropdown (`docs/shared-ui.md`). */
  triggerTutorialId?: string
  name?: string
  required?: boolean
}

type TriggerAria = Pick<
  AppSelectProps,
  | 'triggerAriaLabel'
  | 'triggerAriaLabelledBy'
  | 'triggerAriaDescribedBy'
  | 'triggerAriaInvalid'
  | 'triggerTitle'
  | 'triggerTutorialId'
>
const triggerAria = (props: TriggerAria) => ({
  'aria-label': props.triggerAriaLabel,
  'aria-labelledby': props.triggerAriaLabelledBy,
  'aria-describedby': props.triggerAriaDescribedBy,
  'aria-invalid': props.triggerAriaInvalid,
  title: props.triggerTitle,
  'data-tutorial-id': props.triggerTutorialId,
})

/** The plain trigger's own classes: layout and states only; the caller's classes give the look. */
const PLAIN_TRIGGER_CLASS =
  'flex w-full min-w-0 items-center justify-between gap-1.5 whitespace-nowrap text-left focus:outline-none focus-visible:ring-1 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-50 [&>span]:min-w-0 [&>span]:truncate'

const PlainSelectTrigger = React.forwardRef<
  React.ElementRef<typeof SelectPrimitive.Trigger>,
  React.ComponentPropsWithoutRef<typeof SelectPrimitive.Trigger>
>(({ className, children, ...props }, ref) => (
  <SelectPrimitive.Trigger ref={ref} className={cn(PLAIN_TRIGGER_CLASS, className)} {...props}>
    {children}
    <SelectPrimitive.Icon asChild>
      <ChevronDown className="h-4 w-4 shrink-0 opacity-50" />
    </SelectPrimitive.Icon>
  </SelectPrimitive.Trigger>
))
PlainSelectTrigger.displayName = 'PlainSelectTrigger'

/** Consecutive options with the same group, so each group renders once under its heading. */
function groupRuns<T extends { option: SelectOption }>(entries: T[]) {
  const runs: { group?: string; entries: T[] }[] = []
  for (const entry of entries) {
    const last = runs[runs.length - 1]
    if (last && last.group === entry.option.group) last.entries.push(entry)
    else runs.push({ group: entry.option.group, entries: [entry] })
  }
  return runs
}

/** A compact trigger sized like a 32 px workspace field (road designer, ribbon panes). */
const compactSelectTriggerClass =
  'h-8 w-full min-w-0 gap-1.5 bg-background px-2 py-1 text-base shadow-none md:text-xs [&>span]:min-w-0 [&>span]:truncate'
/** Menu content for a compact select that may open inside a fullscreen workspace or its dialogs. */
const workspaceSelectContentClass = 'z-workspace-popover text-base md:text-xs'

const EMPTY_SELECT_VALUE = '__app_select_empty__'

/** A key that types a character into a closed dropdown's search: printable, no command modifier. */
const isTypeaheadKey = (event: React.KeyboardEvent) =>
  event.key.length === 1 && !event.ctrlKey && !event.metaKey && !event.altKey

/**
 * Typing on a closed dropdown opens it on the first option the letters match, so Enter picks it,
 * rather than changing the value unseen as Radix's closed typeahead does. The letters typed before
 * the menu takes focus are handed to its own typeahead once it has, so "he" typed quickly still
 * finds "Height".
 */
function useOpenOnType(open: boolean, setOpen: (open: boolean) => void) {
  const contentRef = React.useRef<HTMLDivElement>(null)
  const pending = React.useRef('')
  React.useEffect(() => {
    if (!open || !pending.current) return
    let frame = 0
    let tries = 0
    const deliver = () => {
      const content = contentRef.current
      const target = document.activeElement
      if (content && target instanceof HTMLElement && content.contains(target)) {
        const text = pending.current
        pending.current = ''
        for (const key of text) target.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true }))
        return
      }
      if (++tries < 30) frame = requestAnimationFrame(deliver)
      else pending.current = ''
    }
    frame = requestAnimationFrame(deliver)
    return () => cancelAnimationFrame(frame)
  }, [open])
  const onKeyDown = (event: React.KeyboardEvent<HTMLButtonElement>) => {
    if (open || !isTypeaheadKey(event)) return
    // A space opens the menu as usual, unless it continues letters already typed.
    if (event.key === ' ' && !pending.current) return
    event.preventDefault()
    pending.current += event.key
    setOpen(true)
  }
  return { contentRef, onKeyDown }
}

/**
 * What a list of options draws, as a key: equal keys draw the same menu. Null when a label is not
 * plain text, which only the option list itself can stand for.
 */
function optionsKey(options: readonly SelectOption[], contentClassName: string | undefined): string | null {
  const parts: unknown[] = [contentClassName ?? '']
  for (const option of options) {
    if (typeof option.label !== 'string' && typeof option.label !== 'number') return null
    parts.push(option.value, option.label, !!option.disabled, option.title ?? '', option.group ?? '')
  }
  return JSON.stringify(parts)
}

/**
 * The options the menu was last drawn from while they draw the same menu. Radix renders a closed
 * select's whole item list on every render (it reads the items for the trigger's typeahead), and
 * callers build `options` afresh each render, so without this a page that re-renders often (the
 * road designer's station hover) re-renders thousands of menu items it cannot show.
 */
function useHeldOptions(options: SelectOption[], contentClassName: string | undefined) {
  const key = optionsKey(options, contentClassName)
  const [held, setHeld] = React.useState({ key, options, contentClassName })
  if (key === null) return { options, contentClassName }
  if (held.key !== key) {
    setHeld({ key, options, contentClassName })
    return { options, contentClassName }
  }
  return held
}

function AppSelect({
  value,
  onValueChange,
  options,
  placeholder,
  className,
  triggerClassName,
  contentClassName,
  triggerAriaLabel,
  id,
  disabled,
  searchable,
  searchPlaceholder,
  triggerRef,
  plainTrigger,
  triggerAriaLabelledBy,
  triggerAriaDescribedBy,
  triggerAriaInvalid,
  triggerTitle,
  triggerTutorialId,
  name,
  required,
  ...props
}: AppSelectProps & Omit<React.HTMLAttributes<HTMLDivElement>, 'onChange' | 'defaultValue'>) {
  const aria = {
    triggerAriaLabel,
    triggerAriaLabelledBy,
    triggerAriaDescribedBy,
    triggerAriaInvalid,
    triggerTitle,
    triggerTutorialId,
  }
  if (searchable)
    return (
      <div className={className} {...props}>
        <SearchableSelect
          value={value}
          onValueChange={onValueChange}
          options={options}
          placeholder={placeholder}
          triggerClassName={triggerClassName}
          contentClassName={contentClassName}
          {...aria}
          id={id}
          disabled={disabled}
          searchPlaceholder={searchPlaceholder}
          triggerRef={triggerRef}
          plainTrigger={plainTrigger}
        />
      </div>
    )
  return (
    <div className={className} {...props}>
      <PlainSelect
        value={value}
        onValueChange={onValueChange}
        options={options}
        placeholder={placeholder}
        triggerClassName={triggerClassName}
        contentClassName={contentClassName}
        {...aria}
        id={id}
        disabled={disabled}
        triggerRef={triggerRef}
        plainTrigger={plainTrigger}
        name={name}
        required={required}
      />
    </div>
  )
}

function PlainSelect({
  value,
  onValueChange,
  options,
  placeholder,
  triggerClassName,
  contentClassName,
  triggerAriaLabel,
  triggerAriaLabelledBy,
  triggerAriaDescribedBy,
  triggerAriaInvalid,
  triggerTitle,
  triggerTutorialId,
  id,
  disabled,
  triggerRef,
  plainTrigger,
  name,
  required,
}: Omit<AppSelectProps, 'className' | 'searchable' | 'searchPlaceholder'>) {
  const hasEmptyOption = options.some((option) => option.value === '')
  const radixValue = hasEmptyOption && value === '' ? EMPTY_SELECT_VALUE : value
  const selectedOption = options.find((option) => option.value === value)
  const selectedLabel = selectedOption?.selectedLabel ?? selectedOption?.label
  const Trigger = plainTrigger ? PlainSelectTrigger : SelectTrigger
  // A stable handler keeps Radix's select context unchanged across renders, so the held menu
  // below is skipped rather than re-rendered; it always calls the caller's latest handler.
  const latestChange = React.useRef(onValueChange)
  React.useLayoutEffect(() => {
    latestChange.current = onValueChange
  })
  const change = React.useCallback(
    (nextValue: string) => latestChange.current(nextValue === EMPTY_SELECT_VALUE ? '' : nextValue),
    [],
  )
  const menu = useHeldOptions(options, contentClassName)
  const [open, setOpen] = React.useState(false)
  const { contentRef, onKeyDown: openOnType } = useOpenOnType(open, setOpen)
  const content = React.useMemo(() => {
    const item = ({ option, index }: { option: SelectOption; index: number }) => (
      <SelectItem
        key={`${index}:${option.value}`}
        value={option.value === '' ? EMPTY_SELECT_VALUE : option.value}
        disabled={option.disabled}
        title={option.title}
        data-value={option.value}
      >
        {option.label}
      </SelectItem>
    )
    return (
      <SelectContent ref={contentRef} className={menu.contentClassName}>
        {groupRuns(menu.options.map((option, index) => ({ option, index }))).map((run, runIndex) =>
          run.group === undefined ? (
            run.entries.map(item)
          ) : (
            <SelectGroup key={`group:${runIndex}`}>
              <SelectLabel className="text-xs text-muted-foreground">{run.group}</SelectLabel>
              {run.entries.map(item)}
            </SelectGroup>
          ),
        )}
      </SelectContent>
    )
  }, [menu.options, menu.contentClassName, contentRef])

  return (
    <Select
      value={radixValue}
      onValueChange={change}
      open={open}
      onOpenChange={setOpen}
      disabled={disabled}
      name={name}
      required={required}
    >
      <Trigger
        ref={triggerRef}
        id={id}
        className={triggerClassName}
        {...triggerAria({
          triggerAriaLabel,
          triggerAriaLabelledBy,
          triggerAriaDescribedBy,
          triggerAriaInvalid,
          triggerTitle,
          triggerTutorialId,
        })}
        data-value={value}
        data-select-trigger=""
        onKeyDown={openOnType}
      >
        <SelectValue placeholder={placeholder}>{selectedLabel}</SelectValue>
      </Trigger>
      {content}
    </Select>
  )
}

const optionText = (option: SelectOption) =>
  option.searchText ?? (typeof option.label === 'string' ? option.label : String(option.value))

/**
 * The searchable form of `AppSelect`: the same trigger, with a filter box over the list. Built on
 * Radix Popover so it layers, traps focus and dismisses correctly inside dialogs. The box is an
 * ARIA combobox driving a listbox; arrows move, Enter picks, Escape closes and returns focus.
 */
function SearchableSelect({
  value,
  onValueChange,
  options,
  placeholder,
  triggerClassName,
  contentClassName,
  triggerAriaLabel,
  triggerAriaLabelledBy,
  triggerAriaDescribedBy,
  triggerAriaInvalid,
  triggerTitle,
  triggerTutorialId,
  id,
  disabled,
  searchPlaceholder = 'Search…',
  triggerRef,
  plainTrigger,
}: Omit<AppSelectProps, 'className' | 'searchable' | 'name' | 'required'>) {
  const [open, setOpen] = React.useState(false)
  const [query, setQuery] = React.useState('')
  const selected = options.find((option) => option.value === value)
  const needle = query.trim().toLowerCase()
  const shown = needle ? options.filter((option) => optionText(option).toLowerCase().includes(needle)) : options
  // Only keyboard moves scroll the list; scrolling under a moving pointer would chase it.
  const portalContainer = usePanelPortalContainer()
  const theme = useWorkspaceThemeClass()
  const combobox = useSearchCombobox({
    items: shown,
    isDisabled: (option) => Boolean(option.disabled),
    homeEnd: true,
    activateOnHover: true,
    onPick: (option) => {
      onValueChange(option.value)
      setOpen(false)
    },
  })
  const listId = combobox.listId
  const changeOpen = (next: boolean) => {
    if (next) {
      setQuery('')
      combobox.setActiveIndex(
        Math.max(
          0,
          options.findIndex((option) => option.value === value),
        ),
        { scroll: true },
      )
    }
    setOpen(next)
  }
  return (
    <PopoverPrimitive.Root open={open} onOpenChange={changeOpen}>
      <PopoverPrimitive.Trigger asChild disabled={disabled}>
        <button
          ref={triggerRef}
          id={id}
          type="button"
          role="combobox"
          {...triggerAria({
            triggerAriaLabel,
            triggerAriaLabelledBy,
            triggerAriaDescribedBy,
            triggerAriaInvalid,
            triggerTitle,
            triggerTutorialId,
          })}
          aria-haspopup="listbox"
          aria-expanded={open}
          aria-controls={open ? listId : undefined}
          data-value={value}
          data-select-trigger=""
          onKeyDown={(event) => {
            if (open) return
            if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
              event.preventDefault()
              changeOpen(true)
            } else if (isTypeaheadKey(event) && event.key !== ' ') {
              // Typing on the closed dropdown starts the search with that letter; Enter picks the first match.
              event.preventDefault()
              changeOpen(true)
              setQuery(event.key)
              combobox.resetActive()
            }
          }}
          className={cn(
            plainTrigger
              ? PLAIN_TRIGGER_CLASS
              : 'flex h-9 w-full items-center justify-between gap-2 whitespace-nowrap rounded-md border border-input bg-transparent px-3 py-2 text-left text-sm shadow-sm ring-offset-background focus:outline-none focus:ring-1 focus:ring-ring disabled:cursor-not-allowed disabled:opacity-50',
            triggerClassName,
          )}
        >
          <span className={cn('min-w-0 truncate', !selected && 'text-muted-foreground')}>
            {selected ? (selected.selectedLabel ?? selected.label) : placeholder}
          </span>
          <ChevronDown className="h-4 w-4 shrink-0 opacity-50" aria-hidden="true" />
        </button>
      </PopoverPrimitive.Trigger>
      <PopoverPrimitive.Portal container={portalContainer ?? undefined}>
        <PopoverPrimitive.Content
          data-floating-layer=""
          align="start"
          sideOffset={4}
          collisionPadding={8}
          className={cn(
            'z-menu flex max-h-[min(20rem,var(--radix-popover-content-available-height))] w-[var(--radix-popover-trigger-width)] min-w-[12.5rem] flex-col overflow-hidden rounded-md border bg-popover p-1 text-sm text-popover-foreground shadow-md',
            theme,
            contentClassName,
          )}
        >
          <input
            {...combobox.inputProps}
            aria-label={`Search ${triggerAriaLabel ?? 'options'}`}
            placeholder={searchPlaceholder}
            value={query}
            onChange={(event) => {
              setQuery(event.target.value)
              combobox.resetActive()
            }}
            className="mb-1 h-8 w-full shrink-0 rounded-sm border border-input bg-background px-2 text-base outline-none focus:ring-1 focus:ring-ring md:text-sm"
          />
          <SearchResultList
            combobox={combobox}
            aria-label={triggerAriaLabel}
            className="min-h-0 overflow-y-auto"
            getKey={(option, index) => `${index}:${option.value}`}
            getGroup={(option) => option.group}
            groupHeadingClassName="px-2 py-1.5 text-xs font-semibold text-muted-foreground"
            isSelected={(option) => option.value === value}
            optionAttributes={(option) => ({ 'data-value': option.value, title: option.title })}
            optionClassName={({ active, disabled }) =>
              cn(
                'relative flex cursor-default select-none items-center rounded-sm py-1.5 pl-2 pr-8',
                active && 'bg-accent text-accent-foreground',
                disabled && 'pointer-events-none opacity-50',
              )
            }
            renderOption={(option) => (
              <>
                {option.label}
                {option.value === value && <Check className="absolute right-2 h-4 w-4" aria-hidden="true" />}
              </>
            )}
            empty={<p className="px-2 py-1.5 text-muted-foreground">No matches</p>}
          />
        </PopoverPrimitive.Content>
      </PopoverPrimitive.Portal>
    </PopoverPrimitive.Root>
  )
}

export type { SelectOption, AppSelectProps }
export {
  AppSelect,
  compactSelectTriggerClass,
  workspaceSelectContentClass,
  Select,
  SelectGroup,
  SelectValue,
  SelectTrigger,
  SelectContent,
  SelectLabel,
  SelectItem,
  SelectSeparator,
  SelectScrollUpButton,
  SelectScrollDownButton,
}
