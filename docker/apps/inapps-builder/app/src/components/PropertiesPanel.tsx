import { useBuilder } from '../store/store'
import { REGISTRY } from '../types/registry'

export function PropertiesPanel() {
  const design = useBuilder((s) => s.design)
  const Panel = REGISTRY[design.type].PropertiesPanel
  return <Panel design={design} />
}
