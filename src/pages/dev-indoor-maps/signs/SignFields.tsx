import { useState } from 'react'
import { Copy, MoveDown, MoveUp, Spline, Trash2 } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { ColorField } from '@/components/ui/color-field'
import {
  CheckboxField,
  FORM_INPUT_CLASS,
  FormField,
  NullableNumberField,
  NumberField,
  SelectField,
} from '@/components/ui/form-field'
import type { Align, Colour, SignBlock, SignDesign, SignItem } from './signArt'
import { asShape, itemNames } from './signEdit'
import { faces, hasLetters, type Face } from './signLetters'

/** Centimetres in the fields, metres in the file. */
const toCm = (metres: number) => Math.round(metres * 1000) / 10
const toMetres = (cm: number) => Math.round(cm * 10) / 1000

function Cm({
  label,
  value,
  onChange,
  least,
}: {
  label: string
  value: number
  onChange: (metres: number) => void
  least?: number
}) {
  return (
    <NumberField
      label={label}
      value={toCm(value)}
      min={least}
      step={1}
      precision={1}
      updateOn="commit"
      onValueChange={(cm) => onChange(toMetres(cm))}
    />
  )
}
/** Every colour the sign has already, so that two greens stay the same green. */
const paintsOf = ({ items, blocks = [] }: SignDesign) => [...new Set([...items, ...blocks].map(({ fill }) => fill))]
function Paint({ design, fill, onChange }: { design: SignDesign; fill: Colour; onChange: (fill: Colour) => void }) {
  return (
    <FormField label="Colour" group>
      <ColorField
        label="Colour"
        value={fill}
        resettable={false}
        presets={paintsOf(design)}
        onChange={(value) => value && onChange(value.toLowerCase() as Colour)}
      />
    </FormField>
  )
}
const aligns = [
  { value: 'left', label: 'From the left' },
  { value: 'middle', label: 'In the middle' },
  { value: 'right', label: 'To the right' },
] as const satisfies readonly { value: Align; label: string }[]

/** Lines for words that cannot be read, each a share of the width, as somebody types them. */
function Rows({ rows, onChange }: { rows: number[]; onChange: (rows: number[]) => void }) {
  const plain = rows.map((row) => Math.round(row * 100)).join(', ')
  const [typed, setTyped] = useState<string>()
  const read = (text: string) =>
    text
      .split(/[\s,]+/)
      .filter(Boolean)
      .map(Number)
  const good = (values: number[]) => values.length > 0 && values.length <= 40 && values.every((v) => v >= 2 && v <= 100)
  const text = typed ?? plain
  return (
    <FormField
      label="Lines"
      hint="The width of each, in percent: 100, 80, 90."
      error={good(read(text)) ? undefined : 'Write a number from 2 to 100 for each line.'}
    >
      <input
        className={FORM_INPUT_CLASS}
        value={text}
        onChange={(event) => {
          setTyped(event.target.value)
          const values = read(event.target.value)
          if (good(values)) onChange(values.map((v) => v / 100))
        }}
        onBlur={() => setTyped(undefined)}
      />
    </FormField>
  )
}

export function ItemFields({
  design,
  item,
  index,
  onChange,
  onOrder,
  onCopy,
  onRemove,
  onSettle,
}: {
  design: SignDesign
  item: SignItem
  index: number
  onChange: (item: SignItem, field?: string) => void
  onOrder: (to: number) => void
  onCopy: () => void
  onRemove: () => void
  onSettle: () => void
}) {
  const shaped = ['rect', 'ellipse'].includes(item.type)
  return (
    <div className="space-y-3" onBlur={onSettle}>
      <div className="flex flex-wrap items-center gap-1">
        <h3 className="min-w-0 flex-1 truncate text-sm font-semibold">{itemNames[item.type]}</h3>
        <Button
          variant="ghost"
          size="icon-sm"
          title="Over the next shape"
          aria-label="Over the next shape"
          disabled={index === design.items.length - 1}
          onClick={() => onOrder(index + 1)}
        >
          <MoveUp />
        </Button>
        <Button
          variant="ghost"
          size="icon-sm"
          title="Under the shape before it"
          aria-label="Under the shape before it"
          disabled={!index}
          onClick={() => onOrder(index - 1)}
        >
          <MoveDown />
        </Button>
        <Button variant="ghost" size="icon-sm" title="Copy" aria-label="Copy" onClick={onCopy}>
          <Copy />
        </Button>
        <Button variant="ghost" size="icon-sm" title="Delete" aria-label="Delete" onClick={onRemove}>
          <Trash2 />
        </Button>
      </div>
      {item.type === 'text' && (
        <FormField
          label="Words"
          error={
            !item.text.trim()
              ? 'Write something, or delete it.'
              : hasLetters(item.text, item.face)
                ? undefined
                : 'One of these letters cannot be drawn.'
          }
        >
          <input
            className={FORM_INPUT_CLASS}
            value={item.text}
            onChange={(event) => onChange({ ...item, text: event.target.value }, 'words ' + index)}
          />
        </FormField>
      )}
      {item.type === 'said' && (
        <p className="text-xs leading-5 text-muted-foreground">
          Each sign with this drawing has words of its own here. They are in the campus editor, under Places.
        </p>
      )}
      <Paint design={design} fill={item.fill} onChange={(fill) => onChange({ ...item, fill })} />
      <div className="grid grid-cols-2 gap-2">
        {'x' in item && (
          <>
            <Cm label="Right of the middle, cm" value={item.x} onChange={(x) => onChange({ ...item, x })} />
            <Cm label="Above the ground, cm" value={item.y} onChange={(y) => onChange({ ...item, y })} />
          </>
        )}
        {item.type === 'rect' && (
          <>
            <Cm label="Width, cm" value={item.w} least={0.1} onChange={(w) => onChange({ ...item, w })} />
            <Cm label="Height, cm" value={item.h} least={0.1} onChange={(h) => onChange({ ...item, h })} />
            <Cm
              label="Round corners, cm"
              value={item.round ?? 0}
              least={0}
              onChange={(round) => onChange({ ...item, round: round || undefined })}
            />
          </>
        )}
        {item.type === 'ellipse' && (
          <>
            <Cm label="Width, cm" value={item.rx * 2} least={0.2} onChange={(w) => onChange({ ...item, rx: w / 2 })} />
            <Cm label="Height, cm" value={item.ry * 2} least={0.2} onChange={(h) => onChange({ ...item, ry: h / 2 })} />
          </>
        )}
        {item.type === 'line' && (
          <Cm label="Thickness, cm" value={item.wide} least={0.1} onChange={(wide) => onChange({ ...item, wide })} />
        )}
        {(item.type === 'text' || item.type === 'said') && (
          <>
            <Cm
              label="Height of letters, cm"
              value={item.size}
              least={0.1}
              onChange={(size) => onChange({ ...item, size })}
            />
            <SelectField
              label="Letters"
              value={item.face ?? 'sans'}
              onChange={(event) => {
                const face = event.target.value as Face
                onChange({ ...item, face: face === 'sans' ? undefined : face })
              }}
            >
              {Object.entries(faces).map(([face, label]) => (
                <option key={face} value={face}>
                  {label}
                </option>
              ))}
            </SelectField>
          </>
        )}
        {item.type === 'text' && (
          <NullableNumberField
            label="Widest, cm"
            value={item.most === undefined ? null : toCm(item.most)}
            min={0.1}
            step={1}
            precision={1}
            placeholder="Any"
            updateOn="commit"
            onValueChange={(cm) => onChange({ ...item, most: cm === null ? undefined : toMetres(cm) })}
          />
        )}
        {item.type === 'said' && (
          <>
            <Cm label="Widest, cm" value={item.most} least={0.1} onChange={(most) => onChange({ ...item, most })} />
            <Cm
              label="From line to line, cm"
              value={item.step}
              least={0.1}
              onChange={(step) => onChange({ ...item, step })}
            />
          </>
        )}
        {item.type === 'print' && (
          <>
            <Cm label="Width, cm" value={item.w} least={0.1} onChange={(w) => onChange({ ...item, w })} />
            <Cm
              label="From line to line, cm"
              value={item.step}
              least={0.1}
              onChange={(step) => onChange({ ...item, step })}
            />
          </>
        )}
        <NumberField
          label="Turned left, degrees"
          value={item.turn ?? 0}
          min={-360}
          max={360}
          step={5}
          precision={1}
          updateOn="commit"
          onValueChange={(turn) => onChange({ ...item, turn: turn || undefined })}
        />
      </div>
      {item.type === 'print' && (
        <Rows rows={item.rows} onChange={(rows) => onChange({ ...item, rows }, 'rows ' + index)} />
      )}
      {(item.type === 'text' || item.type === 'print') && (
        <SelectField
          label="Starts"
          value={item.align ?? 'left'}
          onChange={(event) => {
            const align = event.target.value as Align
            onChange({ ...item, align: align === 'left' ? undefined : align })
          }}
        >
          {aligns.map(({ value, label }) => (
            <option key={value} value={value}>
              {label}
            </option>
          ))}
        </SelectField>
      )}
      {item.type === 'line' && (
        <>
          <SelectField
            label="Arrow"
            value={item.arrow ?? ''}
            onChange={(event) => onChange({ ...item, arrow: (event.target.value || undefined) as typeof item.arrow })}
          >
            <option value="">None</option>
            <option value="end">At its end</option>
            <option value="start">At its start</option>
            <option value="both">At both ends</option>
          </SelectField>
          <CheckboxField
            label="Goes back to where it started"
            checked={!!item.closed}
            onCheckedChange={(on) => onChange({ ...item, closed: on || undefined })}
          />
        </>
      )}
      {(item.type === 'shape' || item.type === 'line') && (
        <p className="text-xs leading-5 text-muted-foreground">
          Drag a point to move it. Press twice on the shape for a point more; choose a point and press Delete for one
          fewer.
        </p>
      )}
      <FormField label="Name in the list">
        <input
          className={FORM_INPUT_CLASS}
          value={item.name ?? ''}
          placeholder={itemNames[item.type]}
          onChange={(event) => onChange({ ...item, name: event.target.value || undefined }, 'name ' + index)}
        />
      </FormField>
      {design.post !== undefined && (
        <CheckboxField
          label="A metal plate of its own, with a bare back"
          checked={!!item.plate}
          onCheckedChange={(on) => onChange({ ...item, plate: on || undefined })}
        />
      )}
      {shaped && (
        <Button variant="outline" size="sm" onClick={() => onChange(asShape(item))}>
          <Spline /> Edit its points
        </Button>
      )}
    </div>
  )
}

export function BlockFields({
  design,
  block,
  onChange,
}: {
  design: SignDesign
  block: SignBlock
  onChange: (block: SignBlock) => void
}) {
  return (
    <div className="space-y-3">
      <h3 className="text-sm font-semibold">{block.name ?? 'Board or post'}</h3>
      <Paint design={design} fill={block.fill} onChange={(fill) => onChange({ ...block, fill })} />
      <div className="grid grid-cols-2 gap-2">
        <Cm
          label="Right of the middle, cm"
          value={block.x ?? 0}
          onChange={(x) => onChange({ ...block, x: x || undefined })}
        />
        <Cm label="Width, cm" value={block.w} least={0.1} onChange={(w) => onChange({ ...block, w })} />
        <Cm label="Thickness, cm" value={block.thick} least={0.1} onChange={(thick) => onChange({ ...block, thick })} />
        <Cm label="Top, cm" value={block.high} least={0.1} onChange={(high) => onChange({ ...block, high })} />
        <NullableNumberField
          label="Foot, cm"
          value={block.low === undefined ? null : toCm(block.low)}
          step={1}
          precision={1}
          placeholder="In the ground"
          updateOn="commit"
          onValueChange={(cm) => onChange({ ...block, low: cm === null ? undefined : toMetres(cm) })}
        />
      </div>
    </div>
  )
}
