import { describe, expect, it } from 'vitest'
import {
  findLocalGovernment,
  isRecognitionOnlyName,
  localGovernmentPlaceName,
  readStatement,
} from './publishedStatements'

describe('readStatement', () => {
  it('repeats only what the statement claims', () => {
    expect(
      readStatement(
        'Kelowna is located on the traditional, ancestral, unceded territory of the syilx/Okanagan people.',
      ),
    ).toEqual({ landTerm: 'territory', qualifiers: ['traditional', 'ancestral'], unceded: true })
    expect(
      readStatement('The City of Nanaimo is located on the Traditional Territory of the Snuneymuxw First Nation.'),
    ).toEqual({ landTerm: 'territory', qualifiers: ['traditional'], unceded: false })
    expect(
      readStatement('The City of Victoria is located on the homelands of the Songhees Nation and the Xwsepsum Nation.'),
    ).toEqual({ landTerm: 'homelands', qualifiers: [], unceded: false })
  })

  it('reads "never ceded" as unceded', () => {
    expect(
      readStatement('Vancouver is located on territory that was never ceded by the Musqueam, Squamish, or others.')
        .unceded,
    ).toBe(true)
  })

  it('finds no land claim in thanks or recognition', () => {
    const reading = readStatement(
      'We gratefully acknowledge the T’Sou-ke and Sc’ianew Nations and their enduring relationship with the land.',
    )
    expect(reading).toEqual({ landTerm: null, qualifiers: [], unceded: false })
  })

  it('takes a qualifier only from the words that describe the land', () => {
    expect(readStatement('We gather on the territory of A Nation, the traditional keepers of this land.')).toEqual({
      landTerm: 'territory',
      qualifiers: [],
      unceded: false,
    })
    expect(readStatement('We are on unceded, ancestral and shared Secwepemc territory.')).toEqual({
      landTerm: 'territory',
      qualifiers: ['ancestral', 'shared'],
      unceded: true,
    })
  })

  it('keeps a treaty apart from whose territory it is', () => {
    expect(readStatement('The District is located within Treaty 8 territory, and honours the Dane-zaa.')).toEqual({
      landTerm: null,
      qualifiers: [],
      unceded: false,
      treatyName: 'Treaty 8',
    })
    expect(readStatement('We are on the traditional territory of the Dane-zaa, within Treaty No. 8.')).toMatchObject({
      landTerm: 'territory',
      treatyName: 'Treaty 8',
    })
  })
})

describe('isRecognitionOnlyName', () => {
  it('keeps Métis and urban Indigenous people out of a territorial claim', () => {
    expect(isRecognitionOnlyName('Métis Nation')).toBe(true)
    expect(isRecognitionOnlyName('Metis Nation BC Region 7')).toBe(true)
    expect(isRecognitionOnlyName('Musqueam')).toBe(false)
  })
})

describe('findLocalGovernment', () => {
  const areas = [
    'The Corporation of the City of Nelson',
    'City of Langley',
    'The Corporation of the Township of Langley',
    'City of North Vancouver',
    'The Corporation of the District of North Vancouver',
    'Regional District of Fraser-Fort George',
    'District of Hudsons Hope',
    'Resort Municipality of Whistler',
  ]
  const find = (name: string) => findLocalGovernment(name, areas, (item) => item)

  it('ignores the legal form where the place name is enough', () => {
    expect(localGovernmentPlaceName('The Corporation of the City of Nelson')).toBe('nelson')
    expect(find('City of Nelson')).toBe('The Corporation of the City of Nelson')
    expect(find('District of Hudson’s Hope')).toBe('District of Hudsons Hope')
    expect(find('Regional District of Fraser-Fort George')).toBe('Regional District of Fraser-Fort George')
    expect(find('Whistler')).toBe('Resort Municipality of Whistler')
  })

  it('tells a city from the township or district around it', () => {
    expect(find('City of Langley')).toBe('City of Langley')
    expect(find('Township of Langley')).toBe('The Corporation of the Township of Langley')
    expect(find('District of North Vancouver')).toBe('The Corporation of the District of North Vancouver')
    expect(find('Langley')).toBeNull()
  })
})
