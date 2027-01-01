import { useMemo } from 'react'
import { PLACE_CATEGORIES } from '@/lib/askMap/intent'
import { REGIONS } from '@/lib/askMap/regions'
import type { AskReply, LayerId, ParkLevel, Plan, ReplyPart } from '@/lib/askMap/types'
import { optionalString, requiredString, useWebMCPTools, type WebMCPInput, type WebMCPTool } from '@/lib/webmcp'
import type { AskMapSession } from './useAskMap'

const text = (parts: ReplyPart[]) => parts.map((part) => part.text).join('')

/** The answer as an agent reads it: words, what is on the map by letter, and where it came from. */
function readable(reply: AskReply | null) {
  if (!reply) return { answered: false }
  return {
    answered: true,
    answer: reply.blocks
      .map((block) =>
        block.type === 'text' ? text(block.parts) : block.items.map((item) => `- ${text(item)}`).join('\n'),
      )
      .join('\n'),
    onMap: reply.annotations
      ?.filter(({ letter }) => letter)
      .map(({ letter, name, label, kind }) => ({ letter, name, label, kind })),
    sources: reply.sources,
  }
}

function oneOf<T extends string>(input: WebMCPInput, key: string, options: readonly T[]): T {
  const value = requiredString(input, key)
  if (!options.includes(value as T)) throw new Error(`${key} must be one of ${options.join(', ')}.`)
  return value as T
}

const string = (description: string) => ({ type: 'string', maxLength: 160, description })
const LAYER_IDS: LayerId[] = ['construction', 'conditions', 'fires']
const LEVELS: ParkLevel[] = ['national', 'provincial']

/**
 * The same tools the built-in rules use, offered to an agent in the browser. Each call is shown in the conversation and
 * drawn on the map as if it had been asked there.
 */
export function useAskMapTools({ ask, run }: Pick<AskMapSession, 'ask' | 'run'>) {
  const tools = useMemo<WebMCPTool[]>(() => {
    const tool = (
      name: string,
      title: string,
      description: string,
      properties: Record<string, unknown>,
      required: string[],
      plan: (input: WebMCPInput) => { question: string; plan: Plan },
    ): WebMCPTool => ({
      name,
      title,
      description,
      inputSchema: { type: 'object', properties, required, additionalProperties: false },
      annotations: { readOnlyHint: false, untrustedContentHint: true, consequentialHint: false },
      async execute(input) {
        const { question, plan: made } = plan(input)
        return readable(await run(question, made))
      },
    })
    return [
      {
        name: 'ask_map',
        title: 'Ask the map',
        description:
          'Ask the map a question in plain words, as a person would type it. Read by fixed rules, not a language model; prefer the specific tools when you know what you want.',
        inputSchema: {
          type: 'object',
          properties: { question: string('The question.') },
          required: ['question'],
          additionalProperties: false,
        },
        annotations: { readOnlyHint: false, untrustedContentHint: true, consequentialHint: false },
        execute: async (input) => readable(await ask(requiredString(input, 'question'))),
      },
      tool(
        'map_measure_drive',
        'Measure a drive',
        'Draw the drive between two places, optionally through a third, with its distance and time.',
        { from: string('Start.'), to: string('End.'), via: string('A place to go through.') },
        ['from', 'to'],
        (input) => {
          const [from, to, via] = [
            requiredString(input, 'from'),
            requiredString(input, 'to'),
            optionalString(input, 'via'),
          ]
          return {
            question: `${from} to ${to}${via ? ` through ${via}` : ''}`,
            plan: { tool: 'measure_drive', from, to, ...(via && { via: [via] }) },
          }
        },
      ),
      tool(
        'map_find_parks',
        'Outline parks',
        'Outline national parks, or provincial and state parks, in a region, near a place, or along the last measured drive (leave both out).',
        {
          level: { type: 'string', enum: LEVELS, description: 'provincial also means state parks.' },
          region: { type: 'string', enum: REGIONS.map(({ id }) => id) },
          near: string('A place.'),
        },
        ['level'],
        (input) => {
          const level = oneOf(input, 'level', LEVELS)
          const [region, near] = [optionalString(input, 'region'), optionalString(input, 'near')]
          return {
            question: `${level === 'national' ? 'National' : 'Provincial or state'} parks ${region ? `in ${region}` : near ? `near ${near}` : 'along the way'}`,
            plan: { tool: 'find_parks', level, region, near, alongRoute: !region && !near },
          }
        },
      ),
      tool(
        'map_find_places',
        'Find places nearby',
        'Pin the nearest places of one kind to a named place, from OpenStreetMap.',
        { category: { type: 'string', enum: PLACE_CATEGORIES.map(({ id }) => id) }, near: string('A place.') },
        ['category', 'near'],
        (input) => {
          const category = oneOf(
            input,
            'category',
            PLACE_CATEGORIES.map(({ id }) => id),
          )
          const near = requiredString(input, 'near')
          return {
            question: `${PLACE_CATEGORIES.find(({ id }) => id === category)?.plural} near ${near}`,
            plan: { tool: 'find_places', category, near },
          }
        },
      ),
      tool(
        'map_set_live_layer',
        'Turn a live layer on or off',
        'British Columbia construction, road conditions or wildfires. Turning one on also lists what is along the last measured drive.',
        { layer: { type: 'string', enum: LAYER_IDS }, on: { type: 'boolean' } },
        ['layer', 'on'],
        (input) => {
          const layer = oneOf(input, 'layer', LAYER_IDS)
          return input.on
            ? { question: `Show ${layer}`, plan: { tool: 'read_layer', layer } }
            : { question: `Turn off ${layer}`, plan: { tool: 'set_layer', layer, on: false } }
        },
      ),
    ]
  }, [ask, run])
  useWebMCPTools(tools)
}
