import { Alert } from 'react-native'
import { FieldGroup, Picker, TextInput, Text, useNativeState } from '@expo/ui'
import {
  answer,
  automatic,
  type RelatedOption,
  visibleQuestion,
  answerText,
  formKey,
  formError,
  library,
  optionsFor,
  type FieldForm,
  type Question,
  type Submission,
} from '@/lib/fieldNotes/forms'

export function Choice({
  label,
  value,
  options,
  change,
}: {
  label: string
  value: string
  options: { value: string; label: string }[]
  change: (v: string) => void
}) {
  return (
    <Picker accessibilityLabel={label} selectedValue={value} onValueChange={change}>
      {options.map((o) => (
        <Picker.Item key={o.value} value={o.value} label={o.label} />
      ))}
    </Picker>
  )
}
function Input({
  label,
  initial,
  change,
  max = 1000,
  lines = 1,
  id,
}: {
  label: string
  initial: string
  change: (v: string) => void
  max?: number
  lines?: number
  id?: string
}) {
  const value = useNativeState(initial)
  return (
    <TextInput
      value={value}
      testID={id}
      placeholder={label}
      accessibilityLabel={label}
      maxLength={max}
      multiline={lines > 1}
      numberOfLines={lines}
      onChangeText={change}
    />
  )
}
export { Input }
function QuestionField({
  q,
  s,
  change,
  records,
}: {
  records: RelatedOption[]
  q: Question
  s: Submission
  change: (s: Submission) => void
}) {
  const label = q.label + (q.required ? ' *' : '') + (q.type === 'date' ? ' (YYYY-MM-DD)' : '')
  const options = optionsFor(q)
  const update = (v: string) => change(answer(s, q, v))
  const value = answerText(s, q)
  return (
    <FieldGroup.Section title={label}>
      {automatic(q) ? (
        <Text>
          {value ||
            (q.type === 'accuracy'
              ? 'No GPS accuracy'
              : q.type === 'calculated'
                ? q.formula + ' · waiting for valid inputs'
                : 'Unavailable')}
        </Text>
      ) : q.type === 'related' ? (
        <Choice
          label={label}
          value={value}
          options={[
            { value: '', label: 'Choose a record…' },
            ...(value && !records.some((r) => r.value === value)
              ? [{ value, label: 'Missing record · ' + value }]
              : []),
            ...records,
          ]}
          change={update}
        />
      ) : options ? (
        <Choice
          label={label}
          value={value}
          options={[{ value: '', label: 'Choose…' }, ...options.map((v) => ({ value: v, label: v }))]}
          change={update}
        />
      ) : (
        <Input label={label} initial={value} change={update} id={'answer-' + q.id} />
      )}
    </FieldGroup.Section>
  )
}
export function Fields({
  forms,
  s,
  change,
  records = [],
}: {
  records?: RelatedOption[]
  forms: FieldForm[]
  s?: Submission
  change: (v?: Submission) => void
}) {
  const all = library(forms, s?.form)
  const key = s ? formKey(s.form) : ''
  return (
    <>
      <FieldGroup.Section title="Field form">
        <Choice
          label="Field form"
          value={key}
          options={[
            { value: '', label: 'No form' },
            ...all.map((f) => ({ value: formKey(f), label: f.title + ' · v' + f.version })),
          ]}
          change={(v) => {
            if (v === key) return
            const form = all.find((f) => formKey(f) === v)
            const replace = () => change(form ? { form, answers: {} } : undefined)
            if (s && Object.keys(s.answers).length)
              Alert.alert('Switch forms?', 'The current answers will be cleared.', [
                { text: 'Cancel', style: 'cancel' },
                { text: 'Switch', onPress: replace },
              ])
            else replace()
          }}
        />
        {s ? <Text>{formError(s) || 'Required questions marked with *'}</Text> : null}
      </FieldGroup.Section>
      {s?.form.fields
        .filter((q) => visibleQuestion(s, q))
        .map((q) => (
          <QuestionField records={records} key={key + q.id} s={s} q={q} change={change} />
        ))}
    </>
  )
}
