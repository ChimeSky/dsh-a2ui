import * as React from 'react'
import { A2UI_SETTINGS_NAMESPACE, GENERATION_MODES, PREFERENCE_SWITCHES, type GenerationMode } from '../shared/preferences.js'
import { h } from './h.js'
import { isPlainObject } from '../shared/json.js'

type Key = 'generationMode' | (typeof PREFERENCE_SWITCHES)[number]
type Operation = { op: 'set'; path: [Key]; value: GenerationMode | boolean } | { op: 'unset'; path: [Key] }

interface Snapshot {
  status: 'loading' | 'ready' | 'unavailable'
  value?: Partial<Record<Key, unknown>>
  user?: Partial<Record<Key, unknown>>
  revision?: number
  writable: boolean
}

interface ConfigForm {
  getSnapshot(): Snapshot
  subscribe(listener: () => void): () => void
  mutate(operations: Operation[], expectedRevision?: number): Promise<boolean>
}

export interface PreferencesContext {
  effect(factory: () => (() => void) | void, label?: string): void
  configForms: {
    get(id: string): ConfigForm
    whileServed(names: string[], register: () => () => void): () => void
  }
  slots: {
    inject(slot: string, register: () => () => void): () => void
    register(options: Record<string, unknown>, render: (props: Record<string, unknown>) => ReturnType<typeof h> | null): () => void
  }
}

const keys: readonly Key[] = ['generationMode', ...PREFERENCE_SWITCHES]
const slot = 'plugins.bundle.config'
const actionsSlot = 'plugins.detail.actions'
const panelId = 'dsh-a2ui-generation-preferences'

function PreferencesPanel({ form, t }: { form: ConfigForm; t: (key: string) => string }): ReturnType<typeof h> {
  const subscribe = React.useCallback((listener: () => void) => form.subscribe(listener), [form])
  const getSnapshot = React.useCallback(() => form.getSnapshot(), [form])
  const snapshot = React.useSyncExternalStore(subscribe, getSnapshot, getSnapshot)
  const [saveState, setSaveState] = React.useState<'idle' | 'saving' | 'saved' | 'error'>('idle')
  const inFlight = React.useRef(false)
  const title = React.useId()
  const modeGroup = React.useId()
  const busy = saveState === 'saving'
  const disabled = busy || !snapshot.writable || snapshot.status !== 'ready'
  const edited = keys.filter((key) => Object.hasOwn(snapshot.user ?? {}, key))
  const value = snapshot.value ?? {}

  const save = async (operations: Operation[]): Promise<void> => {
    if (disabled || inFlight.current || operations.length === 0) return
    inFlight.current = true
    setSaveState('saving')
    try {
      setSaveState(await form.mutate(operations, snapshot.revision) ? 'saved' : 'error')
    } catch {
      setSaveState('error')
    } finally {
      inFlight.current = false
    }
  }

  return h('section', { id: panelId, className: 'a2ui-root a2ui-preferences', 'aria-labelledby': title, tabIndex: -1 },
    h('h2', { id: title, className: 'a2ui-preferences-title' }, t('settingsTitle')),
    snapshot.status !== 'ready'
      ? h('p', { className: 'a2ui-caption' }, t(snapshot.status === 'unavailable' ? 'settingsUnavailable' : 'settingsLoading'))
      : h('div', { className: 'a2ui-preferences-content' },
        h('fieldset', { className: 'a2ui-preferences-modes', disabled },
          h('legend', null, t('settingsMode')),
          h('div', { className: 'a2ui-preferences-options' }, ...GENERATION_MODES.map((mode) =>
            h('label', { className: 'a2ui-preferences-option', key: mode },
              h('input', { type: 'radio', name: modeGroup, value: mode, checked: (value.generationMode ?? 'default') === mode,
                onChange: () => { void save([{ op: 'set', path: ['generationMode'], value: mode }]) } }),
              h('span', null, t('settingsMode_' + mode)))))),
        h('div', { className: 'a2ui-preferences-switches' }, ...PREFERENCE_SWITCHES.map((key) =>
          h('label', { className: 'a2ui-preferences-row', key },
            h('span', null, t('settings_' + key)),
            h('input', { type: 'checkbox', role: 'switch', checked: value[key] !== false, disabled,
              onChange: (event: React.ChangeEvent<HTMLInputElement>) => {
                void save([{ op: 'set', path: [key], value: event.currentTarget.checked }])
              } })))),
        h('div', { className: 'a2ui-preferences-footer' },
          h('p', { className: 'a2ui-caption' }, t('settingsHint')),
          h('button', {
            type: 'button', className: 'a2ui-btn a2ui-btn-borderless', disabled: disabled || edited.length === 0,
            onClick: () => { void save(edited.map((key) => ({ op: 'unset', path: [key] }))) },
          }, t('settingsRestore'))),
        h('p', { className: saveState === 'error' ? 'a2ui-error' : 'a2ui-caption', role: saveState === 'error' ? 'alert' : 'status' },
          saveState === 'idle' ? null : t('settings_' + saveState))))
}

export function registerPreferences(ctx: PreferencesContext, t: (key: string) => string): void {
  ctx.effect(() => ctx.configForms.whileServed([A2UI_SETTINGS_NAMESPACE], () => {
    const removePanel = ctx.slots.inject(slot, () =>
      ctx.slots.register({ name: slot, key: A2UI_SETTINGS_NAMESPACE }, () =>
        h(PreferencesPanel, { form: ctx.configForms.get(A2UI_SETTINGS_NAMESPACE), t })))
    const removeAction = ctx.slots.inject(actionsSlot, () =>
      ctx.slots.register({ name: actionsSlot, id: panelId }, ({ subject }) => {
        if (!isPlainObject(subject) || subject.kind !== 'bundle' || !isPlainObject(subject.pkg)
          || subject.pkg.name !== A2UI_SETTINGS_NAMESPACE || subject.pkg.installed !== true) return null
        return h('button', {
          type: 'button',
          className: 'a2ui-btn a2ui-preferences-jump',
          'aria-controls': panelId,
          onClick: (event: React.MouseEvent<HTMLButtonElement>) => {
            const target = event.currentTarget.ownerDocument.getElementById(panelId)
            target?.focus({ preventScroll: true })
            target?.scrollIntoView({ block: 'start' })
          },
        }, t('settingsTitle'))
      }))
    return () => { removeAction(); removePanel() }
  }), 'dsh-a2ui: bundle preferences')
}
