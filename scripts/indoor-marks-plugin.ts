import path from 'node:path'
import { formatMarks, readMarks } from '../src/pages/dev-indoor-maps/campusMarks.ts'
import { editedListPlugin } from './edited-list-plugin.ts'

/** Saves the places from the campus editor (docs/indoor-maps.md, "Edit the places"). The unit tests check the file too. */
export const indoorMarksPlugin = ({
  file = path.join(process.cwd(), 'src/pages/dev-indoor-maps/campus-marks.json'),
}: { file?: string } = {}) =>
  editedListPlugin({
    name: 'indoor-marks-editor',
    address: '__dev_indoor_marks',
    file,
    list: 'marks',
    words: 'places',
    read: (marks) => readMarks({ format: 'campus-marks', version: 1, marks }),
    format: formatMarks,
  })
