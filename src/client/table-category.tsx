import * as React from 'react'
import { h } from './h.js'

export function TableCategory({ label, options, value, onChange }: {
  label: string
  options: readonly [string, string][]
  value: string
  onChange: (value: string) => void
}): ReturnType<typeof h> {
  const id = React.useId()
  const trigger = React.useRef<HTMLButtonElement>(null)
  const menu = React.useRef<HTMLDivElement>(null)
  const typed = React.useRef({ text: '', time: 0 })
  const [active, setActive] = React.useState<number | null>(null)
  const open = active !== null
  const selected = Math.max(0, options.findIndex(([key]) => key === value))
  const activeIndex = Math.min(active ?? selected, options.length - 1)
  const optionId = (index: number): string => id + '-option-' + index

  React.useEffect(() => {
    if (!open || !trigger.current || !menu.current) return
    const button = trigger.current
    const list = menu.current
    const doc = button.ownerDocument
    const window = doc.defaultView
    if (!window) return

    if (typeof list.showPopover === 'function') {
      // The top layer keeps the menu clear of cards and other clipped containers.
      list.setAttribute('popover', 'manual')
      list.showPopover()
      const rect = button.getBoundingClientRect()
      const gap = 4
      const below = window.innerHeight - rect.bottom - gap * 2
      const above = rect.top - gap * 2
      const flip = below < Math.min(list.scrollHeight, 256) && above > below
      Object.assign(list.style, {
        left: Math.max(gap, rect.left) + 'px',
        width: Math.min(rect.width, window.innerWidth - Math.max(gap, rect.left) - gap) + 'px',
        maxHeight: Math.max(0, Math.min(256, flip ? above : below)) + 'px',
        top: flip ? 'auto' : rect.bottom + gap + 'px',
        bottom: flip ? window.innerHeight - rect.top + gap + 'px' : 'auto',
      })
    }

    const close = (): void => setActive(null)
    const outside = (event: Event): void => {
      const path = event.composedPath()
      if (!path.includes(button) && !path.includes(list)) close()
    }
    const onScroll = (event: Event): void => {
      const target = event.target
      if (target === doc || (target instanceof window.Element && target.contains(button))) close()
    }
    doc.addEventListener('pointerdown', outside, true)
    doc.addEventListener('focusin', outside, true)
    window.addEventListener('scroll', onScroll, true)
    window.addEventListener('resize', close)
    return () => {
      doc.removeEventListener('pointerdown', outside, true)
      doc.removeEventListener('focusin', outside, true)
      window.removeEventListener('scroll', onScroll, true)
      window.removeEventListener('resize', close)
      if (list.isConnected && list.hasAttribute('popover') && list.matches(':popover-open')) list.hidePopover()
    }
  }, [open])

  React.useEffect(() => {
    if (!open || !menu.current) return
    const list = menu.current
    const item = list.children[activeIndex]
    if (!item) return
    const box = list.getBoundingClientRect()
    const row = item.getBoundingClientRect()
    if (row.top < box.top) list.scrollTop += row.top - box.top - list.clientTop
    else if (row.bottom > box.top + list.clientTop + list.clientHeight) {
      list.scrollTop += row.bottom - (box.top + list.clientTop + list.clientHeight)
    }
  }, [open, activeIndex])

  function choose(index: number): void {
    setActive(null)
    typed.current.text = ''
    onChange(options[index][0])
  }

  function onKeyDown(event: React.KeyboardEvent<HTMLButtonElement>): void {
    const { key } = event
    if (event.nativeEvent.isComposing || event.ctrlKey || event.metaKey || event.altKey) return
    if (key === 'ArrowDown' || key === 'ArrowUp') {
      setActive(open ? Math.max(0, Math.min(options.length - 1, activeIndex + (key === 'ArrowDown' ? 1 : -1))) : selected)
    } else if (key === 'Home' || key === 'End') {
      setActive(key === 'Home' ? 0 : options.length - 1)
    } else if (open && (key === 'Enter' || key === ' ')) {
      choose(activeIndex)
    } else if (open && key === 'Escape') {
      setActive(null)
      event.stopPropagation()
    } else if (key === 'Tab') {
      setActive(null)
      return
    } else if (key.length === 1 && key !== ' ') {
      const time = Date.now()
      const char = key.toLowerCase()
      const previous = time - typed.current.time <= 600 ? typed.current.text : ''
      const prefix = previous === char ? char : previous + char
      typed.current = { text: prefix, time }
      const start = prefix.length === 1 ? activeIndex + 1 : activeIndex
      for (let offset = 0; offset < options.length; offset++) {
        const index = (start + offset) % options.length
        if (options[index][1].toLowerCase().startsWith(prefix)) {
          setActive(index)
          break
        }
      }
    } else {
      return
    }
    event.preventDefault()
  }

  return h('div', { className: 'a2ui-table-control a2ui-table-category' },
    h('span', { id: id + '-label' }, label),
    h('button', {
      ref: trigger, type: 'button', className: 'a2ui-input a2ui-table-category-trigger', role: 'combobox',
      'aria-labelledby': id + '-label', 'aria-expanded': open, 'aria-controls': open ? id : undefined,
      'aria-activedescendant': open ? optionId(activeIndex) : undefined,
      onClick: () => {
        typed.current.text = ''
        setActive(open ? null : selected)
      },
      onKeyDown,
    }, h('span', { title: options[selected][1] }, options[selected][1])),
    open ? h('div', { ref: menu, id, role: 'listbox', className: 'a2ui-table-category-menu', 'aria-labelledby': id + '-label' },
      ...options.map(([key, name], index) => h('div', {
        key, id: optionId(index), role: 'option', className: 'a2ui-table-category-option',
        'aria-selected': key === value, 'data-active': index === activeIndex ? '' : undefined,
        onMouseDown: (event: React.MouseEvent) => event.preventDefault(),
        onClick: () => {
          trigger.current?.focus({ preventScroll: true })
          choose(index)
        },
      }, h('span', null, name))),
    ) : null,
  )
}
