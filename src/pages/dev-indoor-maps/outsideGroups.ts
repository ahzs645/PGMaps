/** The files of `outside/`, one for each part of campus. */
import building06 from './outside/building-06.json'
import courts from './outside/courts.json'
import healthLearning from './outside/health-learning.json'
import northEast from './outside/north-east.json'
import northPlaza from './outside/north-plaza.json'
import residences from './outside/residences.json'
import researchSport from './outside/research-sport.json'
import studentServices from './outside/student-services.json'
import teaching from './outside/teaching.json'
import westFront from './outside/west-front.json'
import type { OutsideGroup } from './outside'

export const outsideGroups = [
  northEast,
  residences,
  studentServices,
  courts,
  teaching,
  building06,
  northPlaza,
  researchSport,
  healthLearning,
  westFront,
].flatMap(({ groups }) => groups as unknown as OutsideGroup[])
/** The same list each time, as what is made from it is kept by it. */
const byVenue = new Map<OutsideGroup['on'], OutsideGroup[]>()

export const outsideOf = (on: OutsideGroup['on']) => {
  const found = byVenue.get(on) ?? outsideGroups.filter((group) => group.on === on)
  byVenue.set(on, found)
  return found
}
