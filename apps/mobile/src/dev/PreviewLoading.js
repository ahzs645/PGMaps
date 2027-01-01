// Metro routes development Fast Refresh here. Keep React Native's own
// loading view during startup and for errors and dismissible messages.
import loading from 'pgmaps-native-loading-view'
import { beginPreview, endPreview } from './preview'
export default {
  showMessage(message, type, options) {
    if (type === 'refresh' && !options?.dismissButton && beginPreview()) return
    loading.showMessage(message, type, options)
  },
  hide() {
    endPreview()
    loading.hide()
  },
}
