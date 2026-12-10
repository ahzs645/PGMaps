import type { PitCheck, PitCheckContext } from './types'

const bcLaws = 'https://www.bclaws.gov.bc.ca/civix/document/id/complete/statreg/'

export function wildlifeCheck({ answers }: PitCheckContext): PitCheck {
  const bird = answers['bird-egg-effect']
  const nest = answers['bird-nest-effect']
  const effect = bird === 'yes' || nest === 'listed' || nest === 'occupied'
  const assessed = bird === 'no' && (nest === 'other-unoccupied' || nest === 'none')
  const rule =
    'Section 34 covers a bird or its egg and the nest of an eagle, peregrine falcon, gyrfalcon, osprey, heron or burrowing owl, even when empty. It covers other nests while occupied by a bird or its egg.'
  let assessment =
    'Establish species, occupancy and potential disturbance for the clearing and work dates. Check any claimed regulatory exception against the species and conduct.'
  if (effect)
    assessment =
      'Review avoidance and timing. For a claimed s. 11.3 exemption, verify designation, Schedule B or C status and the specific conduct. A permit under s. 3(1)(d) can cover possessing, taking or destroying, subject to its terms and dates.'
  else if (assessed)
    assessment =
      'The field review found no potential effect covered by s. 34 for the proposed work window. Recheck occupancy if the work dates or site conditions change.'
  return {
    id: 'wildlife-birds',
    title: 'Birds, eggs and nests during site work',
    status: effect ? 'review' : assessed ? 'not-triggered' : 'unknown',
    detail: rule + ' ' + assessment,
    inputs: [
      {
        id: 'bird-egg-effect',
        label: 'Could anyone possess, take, injure, molest or destroy a bird or its egg while doing this work?',
        type: 'choice',
        options: [
          { value: 'yes', label: 'A bird or its egg may be affected' },
          { value: 'no', label: 'Field review ruled this out for the planned work dates' },
        ],
      },
      {
        id: 'bird-nest-effect',
        label: 'Which nest could be affected during the planned work?',
        type: 'choice',
        options: [
          { value: 'listed', label: 'A nest of a species listed in s. 34(b), occupied or empty' },
          { value: 'occupied', label: 'A nest occupied by a bird or its egg' },
          { value: 'unresolved', label: 'A nest may be affected and its species or occupancy is unresolved' },
          { value: 'other-unoccupied', label: 'Only an unoccupied nest of another confirmed species' },
          { value: 'none', label: 'Field review found no affected nest for the work dates' },
        ],
      },
    ],
    sources: [
      { label: 'Wildlife Act, s. 34', url: bcLaws + '96488_01#section34' },
      { label: 'Designation and Exemption Regulation, s. 11.3 (certain birds)', url: bcLaws + '168_90#section11.3' },
      { label: 'Permit Regulation, s. 3(1)(d)', url: bcLaws + '253_2000#section3' },
    ],
    record: {
      id: 'bird-nest-assessment',
      request:
        'Dated bird and nest survey for the footprint, species, occupancy and work dates, avoidance plan and any applicable permit or regulatory exception and its conditions',
    },
  }
}
