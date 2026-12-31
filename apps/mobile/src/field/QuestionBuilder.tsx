import { useState } from 'react'
import { ListItem, Text } from '@expo/ui'
import { typeLabel, types } from '@/lib/fieldNotes/forms'
import {
  conditions,
  addQuestion,
  moveQuestion,
  changeQuestion,
  questions,
  editQuestions,
  type FormDraft,
  type Item,
} from '@/lib/fieldNotes/designer'
import { Choice, Input } from './Fields'
import { RowContent } from '../components/native/RowContent'
export function QuestionBuilder({ draft, set }: { draft: FormDraft; set: (v: FormDraft) => void }) {
  const [items, replace] = useState(() => questions(draft))
  const [i, pick] = useState(0)
  const q = items[i]
  function apply(next: Item[]) {
    replace(next)
    set(editQuestions(draft, next))
  }
  function change(patch: Partial<Item>) {
    apply(changeQuestion(items, i, patch))
  }
  const opts = conditions(items, i)
  return (
    <>
      {!!q ? (
        <>
          <RowContent>
            <Text>{'Question ' + (i + 1) + ' of ' + items.length}</Text>
            <Choice
              label="Edit question"
              value={String(i)}
              options={items.map((v, j) => ({ label: j + 1 + '. ' + v.label, value: String(j) }))}
              change={(v) => pick(Number(v))}
            />
            <Text>Question label</Text>
            <Input
              key={'label' + items.length + '-' + i}
              label="Question label"
              initial={q.label}
              change={(label) => change({ label: label.replace(/[|]/g, '') })}
              max={100}
            />
            <Text>Question ID</Text>
            <Input
              key={'id' + items.length + '-' + i}
              label="Question ID"
              initial={q.id}
              change={(id) => change({ id: id.replace(/[|]/g, '') })}
              max={40}
            />
            <Text>Answer type</Text>
            <Choice
              label="Answer type"
              value={q.kind}
              options={types.map((value) => ({ value, label: typeLabel(value) }))}
              change={(kind) => change({ kind: kind as Item['kind'] })}
            />
            {q.kind === 'choice' || q.kind === 'number' || q.kind === 'calculated' ? (
              <Input
                key={q.kind + items.length + '-' + i}
                label={
                  q.kind === 'calculated'
                    ? 'Formula (e.g. width * depth)'
                    : q.kind === 'choice'
                      ? 'Comma-separated choices'
                      : 'Min, max'
                }
                initial={q.options}
                change={(options) => change({ options: options.replace(/[|]/g, '') })}
                max={4039}
              />
            ) : null}
          </RowContent>
          <ListItem onPress={() => change({ required: !q.required })}>
            {q.required ? 'Required · Yes' : 'Required · No'}
          </ListItem>
          {opts.length || q.condition ? (
            <RowContent>
              <Text>Show when</Text>
              <Choice
                label="Show when"
                value={q.condition || '-'}
                options={[{ label: 'Always', value: '-' }, ...opts]}
                change={(v) => change({ condition: v === '-' ? '' : v })}
              />
            </RowContent>
          ) : null}
          {i > 0 ? (
            <ListItem
              onPress={() => {
                apply(moveQuestion(items, i, i - 1))
                pick(i - 1)
              }}
            >
              Move earlier
            </ListItem>
          ) : null}
          {i < items.length - 1 ? (
            <ListItem
              onPress={() => {
                apply(moveQuestion(items, i, i + 1))
                pick(i + 1)
              }}
            >
              Move later
            </ListItem>
          ) : null}
          <ListItem
            onPress={() => {
              apply(items.filter((_, n) => n !== i))
              pick(0)
            }}
          >
            Remove question
          </ListItem>
        </>
      ) : null}
      {items.length < 40 ? (
        <ListItem
          onPress={() => {
            apply(addQuestion(items))
            pick(items.length)
          }}
        >
          Add question
        </ListItem>
      ) : null}
    </>
  )
}
