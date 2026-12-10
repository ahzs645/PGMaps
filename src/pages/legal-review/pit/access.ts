import { BC_ROADS_CATALOGUE } from '@/lib/forestry/bcForestRoads'
import { pitRoadLayer } from './accessRoadLayer'
import type { PitCheck, PitCheckContext, PitInput } from './types'

const bcLaws = 'https://www.bclaws.gov.bc.ca/civix/document/id/complete/statreg/'
const roadAct = bcLaws + '04044_01'
const forestAct = bcLaws + '02069_01'
const sources = {
  roads: { label: 'BC Digital Road Atlas', url: pitRoadLayer.catalogue },
  controlled: { label: 'Transportation Act, ss. 48–51', url: roadAct + '#section48' },
  provincial: { label: 'Transportation Act, s. 62', url: roadAct + '#section62' },
  highwayPermit: {
    label: 'BC highway use permit for access',
    url: 'https://www2.gov.bc.ca/gov/content/transportation/funding-engagement-permits/permits/access',
  },
  municipal: { label: 'Community Charter, s. 35', url: bcLaws + '03026_03#section35' },
  bylaw: {
    label: 'Wells Traffic and Streets Bylaw 170, ss. 27–28',
    url: 'https://www.wells.ca/download_file/view/372',
  },
  wells: { label: 'District of Wells Public Works', url: 'https://www.wells.ca/district-wells/public-works' },
  forestService: { label: 'Forest and Range Practices Act, s. 22.1', url: forestAct + '#section22.1' },
  forestResource: { label: 'Forest and Range Practices Act, s. 22.11', url: forestAct + '#section22.11' },
  forestNotice: { label: 'Forest and Range Practices Act, s. 22.12', url: forestAct + '#section22.12' },
  forestWorks: { label: 'Forest and Range Practices Act, s. 23.1', url: forestAct + '#section23.1' },
  forestInventory: { label: 'BC forest tenure road sections', url: BC_ROADS_CATALOGUE },
  miningRoad: { label: 'Mining Right of Way Act, ss. 1–6, 8 and 10', url: bcLaws + '96294_01#section1' },
  land: { label: 'Land Act, ss. 39–40', url: bcLaws + '96245_01#section39' },
  title: { label: 'LTSA title searches', url: 'https://ltsa.ca/property-owners/how-can-i/search-for-a-title/' },
  haida: {
    label: 'Haida Nation v. British Columbia, 2004 SCC 73, paras. 35 and 53',
    url: 'https://decisions.scc-csc.ca/scc-csc/scc-csc/en/item/2189/index.do',
  },
  consultation: {
    label: 'BC consultation guidance and First Nations contacts',
    url: 'https://www2.gov.bc.ca/gov/content/environment/natural-resource-stewardship/consulting-with-first-nations',
  },
}

const roadAuthority = {
  id: 'road-authority',
  label: 'Road status at the planned connection, from road authority or land records',
  type: 'choice',
  options: [
    { value: 'controlled', label: 'Designated provincial controlled access highway' },
    { value: 'provincial', label: 'Other provincial public highway' },
    { value: 'wells', label: 'District of Wells street' },
    { value: 'forest-service', label: 'Forest service road' },
    { value: 'forest-resource', label: 'Forest resource road under the Forest and Range Practices Act' },
    { value: 'mining-road', label: 'Crown land access road built under the Mining Right of Way Act' },
    { value: 'crown', label: 'Crown land corridor under the Land Act' },
    { value: 'private', label: 'Private road' },
    { value: 'other', label: 'Other or multiple road authorities' },
  ],
} satisfies PitInput

const roadWork: PitInput = {
  id: 'road-work',
  label: 'Proposed access work',
  type: 'choice',
  options: [
    { value: 'build', label: 'Build or reopen a connection' },
    { value: 'alter', label: 'Alter the connection or excavate in the road' },
    { value: 'haul', label: 'Use the existing connection for hauling without physical works' },
  ],
}

function roadMapEvidence(context: PitCheckContext): string {
  const map = context.read?.context?.find((row) => row.layer === pitRoadLayer.id)
  if (!map) return 'The mapped road network has not been checked for this corridor.'
  if (map.status === 'failed') return 'The road-centreline lookup failed.'
  const count = map.features.length
  const segments = count === 1 ? 'road segment' : 'road segments'
  if (map.status === 'truncated') return `The partial Digital Road Atlas lookup returned ${count} mapped ${segments}.`
  if (!count) return 'The Digital Road Atlas returned no mapped centreline at this corridor.'
  return `The Digital Road Atlas shows ${count} mapped ${segments} at the corridor. Names and road classes help locate the connection.`
}

// Commencements from BC Laws' tables of legislative changes and Wells Bylaw 170's adoption page.
// For earlier dates, route to the relevant historical documents without applying the current provision.
function roadRoute(authority: string, work: string, date: string): Pick<PitCheck, 'detail' | 'sources' | 'status'> {
  const works = work === 'build' || work === 'alter'
  if (authority === 'controlled' || authority === 'provincial') {
    const highwaySources = [sources.controlled, sources.provincial, sources.highwayPermit]
    if (date < '2004-12-31')
      return {
        status: 'unknown',
        detail:
          'These Transportation Act provisions first took effect on December 31, 2004. Request the highway designation, applicable law and access authorizations in force on the assessment date.',
        sources: highwaySources,
      }
    const designation =
      authority === 'controlled'
        ? 'Obtain the ministerial designation and identify the specific access point. Section 49 requires written ministerial authorization for a private operator to construct or reopen a connection and restricts access to a point built or authorized by the minister.'
        : 'Verify the provincial road limits and designation with the transportation district. Section 62 covers works or occupation on a provincial public highway and related land.'
    const action = works
      ? 'For a new or changed connection, obtain the highway access permit or other applicable authority with its location, approved drawings and conditions.'
      : work === 'haul'
        ? 'Confirm the existing point and whether its authorized use, vehicle limits and conditions cover gravel hauling.'
        : 'Establish whether the proposal creates, reopens, alters or only uses a connection, then obtain the applicable access record and conditions.'
    return { status: 'review', detail: `${designation} ${action}`, sources: highwaySources }
  }
  if (authority === 'wells') {
    const municipalSources = [sources.municipal, sources.bylaw, sources.wells]
    if (date < '2018-10-23')
      return {
        status: 'unknown',
        detail:
          'Wells adopted Bylaw 170 on October 23, 2018. Ask the District for the street dedication, applicable bylaw and authorization in force on the assessment date.',
        sources: municipalSources,
      }
    const municipalWork =
      work === 'haul'
        ? 'Ask the District about any vehicle or load restrictions imposed under Bylaw 170 s. 28 for the proposed haul route.'
        : 'If the work disturbs the street surface or excavates in or under a street, Bylaw 170 s. 27 requires prior written permission from the Chief Administrative Officer for a private operator. Check any applicable street occupancy or vehicle restrictions with the District.'
    return {
      status: 'review',
      detail: `Confirm the street dedication and limits with Wells Public Works. Community Charter s. 35 excepts provincial arterial highways and their intersections from municipal ownership. ${municipalWork}`,
      sources: municipalSources,
    }
  }
  if (authority === 'forest-service' || authority === 'forest-resource') {
    const service = authority === 'forest-service'
    const forestSources = service
      ? [sources.forestService, sources.forestNotice, sources.forestWorks]
      : [sources.forestResource, sources.forestNotice]
    if (date < (service ? '2021-11-25' : '2024-07-15'))
      return {
        status: 'unknown',
        detail:
          'The selected date precedes the version of the forest road provisions used here. Obtain the dated road status and permit, the legislation in force then, and the applicable notice or exemption record.',
        sources: [sources.forestInventory, ...forestSources],
      }
    const use = service
      ? 'For gravel hauling on a forest service road, obtain the s. 22.1 road use permit or ministerial exemption, its route and conditions. Obtain the s. 22.12 notice of intended use.'
      : 'For gravel hauling on a forest resource road, document the basis under s. 22.11(2). It may depend on a specific permit or licence, the road’s construction and use under a mining authorization, or an exemption. Check the notice required for the applicable permit or licence under s. 22.12.'
    const construction =
      service && work !== 'haul'
        ? ' Check whether any proposed works require separate authority for significant road work under s. 23.1.'
        : ''
    return { status: 'review', detail: use + construction, sources: [sources.forestInventory, ...forestSources] }
  }
  if (authority === 'mining-road') {
    if (date < '2010-10-04')
      return {
        status: 'unknown',
        detail:
          'Obtain the Mining Right of Way Act version, approved route and underlying consents or permits in force on the assessment date. The linked industrial and existing-road use provisions were amended on October 4, 2010.',
        sources: [sources.miningRoad],
      }
    const use =
      work === 'haul'
        ? 'For industrial use of an existing access road, check the deemed owner, conditions and any payment for use under ss. 5–6.'
        : 'For a new right of way, establish the recorded holder and qualifying mineral-title purpose under s. 2. A road connecting to a forest service road under this Act also needs the consent in s. 8.'
    return {
      status: 'review',
      detail: `Obtain the s. 3 written Crown consent or permit and the s. 4 minister-approved plan. ${use} A mapped claim does not give a gravel operator a right to construct or use the road.`,
      sources: [sources.miningRoad],
    }
  }
  if (authority === 'crown')
    return {
      status: 'review',
      detail:
        'Request the Crown land file, executed tenure and surveyed corridor. Check whether a Land Act licence of occupation, right of way, easement or other instrument covers this operator, the route, construction, hauling and the assessment date.',
      sources: [sources.land],
    }
  if (authority === 'private')
    return {
      status: 'review',
      detail:
        'Obtain the title, survey plan and the instrument granting road access on each affected parcel. Match its parties, location, permitted use, construction and haul traffic to the proposal. If a mining right of way is claimed, verify the recorded holder, qualifying mineral-title purpose and approved plan or existing-road authority.',
      sources: [sources.title, sources.miningRoad],
    }
  return {
    status: 'unknown',
    detail:
      'Ask the road managers for a plan identifying each actual junction and corridor segment. Check street dedication, provincial designation, forest road status and private or Crown access records as applicable. For Wells, start with District Public Works and the provincial transportation district.',
    sources: [sources.municipal, sources.wells, sources.highwayPermit],
  }
}

function roadStatus(context: PitCheckContext): PitCheck {
  const authority = roadAuthority.options.find((option) => option.value === context.answers[roadAuthority.id])
  return {
    id: 'road-jurisdiction',
    title: 'Road jurisdiction at the connection',
    status: authority && authority.value !== 'other' ? 'review' : 'unknown',
    detail: `${roadMapEvidence(context)} ${authority ? 'Verify the reported road status and limits on the assessment date.' : 'Jurisdiction remains open until the road manager and limits of the connection are documented.'}`,
    sources: [sources.roads, sources.municipal, sources.wells],
    inputs: [roadAuthority],
    record: {
      id: 'road-jurisdiction',
      request:
        'Survey locating each junction and a road manager’s dedication, designation or tenure record identifying who controls each corridor segment',
    },
  }
}

function roadAccess(context: PitCheckContext): PitCheck {
  const route = roadRoute(context.answers[roadAuthority.id], context.answers[roadWork.id], context.date)
  return {
    id: 'road-access',
    title: 'Road access authorization',
    ...route,
    inputs: [roadWork],
    record: {
      id: 'permission',
      request:
        'Road access authorization and plan, including any easement, owner consent or Crown tenure covering the corridor',
    },
  }
}

const crownDecision: PitInput = {
  id: 'crown-decision',
  label: 'Government approval or tenure decision for this footprint',
  type: 'choice',
  options: [
    { value: 'proposed', label: 'A Crown decision is proposed or pending' },
    { value: 'issued', label: 'The Crown has made a decision' },
    { value: 'none', label: 'No Crown decision identified after checking applicable approvals' },
  ],
}

// Only reported project facts can establish a conflicting lead. Map overlaps never do.
function reportedCrownAuthority({ part, answers, date }: PitCheckContext): string | undefined {
  if (part === 'pit') {
    if (
      ['permit', 'written-exemption'].includes(answers['mine-authorization']) ||
      answers['aggregate-rights'] === 'crown'
    )
      return 'Crown permit, exemption or disposition claimed for the pit'
    return
  }
  const road = answers[roadAuthority.id]
  if (['controlled', 'provincial'].includes(road) && ['build', 'alter'].includes(answers[roadWork.id]))
    return 'proposed work at a provincial highway connection'
  if (road === 'crown' || road === 'mining-road') return 'reported Crown land road or right of way'
  if (road === 'forest-service' && date >= '2021-11-25')
    return 'forest service road permit or exemption for gravel hauling'
}

function consultation(context: PitCheckContext): PitCheck {
  const decision = context.answers[crownDecision.id]
  const subject = context.part === 'pit' ? 'pit permit or Crown tenure' : 'road authorization or Crown tenure'
  const check: PitCheck = {
    id: 'crown-consultation',
    title: 'Crown decision and First Nations consultation',
    status: 'unknown',
    detail: `Identify the Crown decision-maker for any ${subject} and ask for the decision-specific consultation assessment. A parcel, claim or road overlap cannot identify all affected rights holders or establish consultation.`,
    inputs: [crownDecision],
    sources: [sources.haida, sources.consultation],
    record: {
      id: 'crown-decision',
      request:
        'Decision file identifying the responsible Crown authority, assessment of potentially affected rights holders and rights, consultation and accommodation where applicable, and any decision and conditions',
    },
  }
  if (context.date < '2004-11-18') {
    check.detail =
      'This assessment date precedes the Haida Nation judgment. Obtain the Crown decision file and consultation authorities applicable at that date.'
    return check
  }
  if (decision === 'proposed' || decision === 'issued') {
    const stage =
      decision === 'issued'
        ? 'Obtain the decision, reasons and conditions, including how potential adverse effects and accommodation were addressed.'
        : 'Request the Crown’s assessment of which rights holders may be affected, the proposed process and any referrals or accommodation measures.'
    check.status = 'review'
    check.detail = `The duty can arise when the Crown knows or ought to know of a potential Aboriginal right or title and contemplates conduct that might adversely affect it. Check treaty rights and relevant agreements with the decision-maker. ${stage} A proponent may perform assigned procedural work. The Crown remains responsible for fulfilling its duty.`
  } else if (decision === 'none') {
    const reported = reportedCrownAuthority(context)
    if (reported) {
      check.detail = `Reconcile the answer with the ${reported}. Identify any existing or proposed Crown decision covering this work and obtain the responsible authority’s assessment.`
    } else {
      check.status = 'not-triggered'
      check.detail = `The reviewer identified no Crown decision for this footprint after checking applicable approvals. Recheck if the ${subject}, another government decision, or the project scope changes.`
      delete check.record
    }
  }
  return check
}

export function accessChecks(context: PitCheckContext): PitCheck[] {
  const decision = consultation(context)
  return context.part === 'access' ? [roadStatus(context), roadAccess(context), decision] : [decision]
}
