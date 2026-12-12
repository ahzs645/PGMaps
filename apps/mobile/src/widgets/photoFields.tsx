import type { PhotoFields } from '@/components/field-notes/PhotoLayerView'

// WKWebView opens the system colour panel and native option menu. Only primitive values return to the editor.
export const photoFields: PhotoFields = {
  Select: ({ onValueChange, ...props }) => (
    <select
      {...props}
      onChange={(e) => onValueChange(e.target.value)}
      style={{
        width: '100%',
        font: 'inherit',
        fontSize: 13,
        fontWeight: 550,
        minHeight: 38,
        padding: '6px 9px',
        borderRadius: 9,
        color: 'inherit',
        backgroundColor: '#8296a11a',
        border: '1px solid #899aa750',
      }}
    />
  ),
  Colour: ({ value, change }) => (
    <input
      type="color"
      aria-label="Custom colour"
      value={value}
      onChange={(e) => change(e.target.value)}
      style={{ width: 38, height: 36, border: 0, padding: 1, background: 'transparent' }}
    />
  ),
}
