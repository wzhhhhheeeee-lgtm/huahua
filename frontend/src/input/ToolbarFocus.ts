export function setupToolbarFocusFallback(bar: HTMLElement): () => void {
  if ('focusGroup' in HTMLElement.prototype) return () => undefined

  const getItems = (): HTMLButtonElement[] =>
    Array.from(bar.querySelectorAll<HTMLButtonElement>('button:not([hidden])')).filter((btn) => {
      if (btn.closest('[popover]')) return false
      return getComputedStyle(btn).display !== 'none'
    })

  const syncTabStops = (active?: Element | null): void => {
    const items = getItems()
    if (items.length === 0) return
    const current = active ?? items.find((item) => item.tabIndex === 0) ?? items[0]
    const target = items.includes(current as HTMLButtonElement) ? current : items[0]
    for (const item of items) {
      item.tabIndex = item === target ? 0 : -1
    }
  }

  const onFocusIn = (event: FocusEvent): void => {
    const target = event.target
    if (target instanceof HTMLButtonElement && !target.closest('[popover]')) {
      syncTabStops(target)
    }
  }

  const onKeyDown = (event: KeyboardEvent): void => {
    const target = event.target
    if (target instanceof Element && target.closest('[popover]')) return
    const items = getItems()
    if (items.length === 0) return
    const currentIndex = items.findIndex((item) => item === document.activeElement)
    if (currentIndex === -1) return

    const vertical = bar.getAttribute('aria-orientation') === 'vertical'
    const rtl = getComputedStyle(bar).direction === 'rtl'
    let delta = 0
    if (vertical) {
      if (event.key === 'ArrowDown') delta = 1
      else if (event.key === 'ArrowUp') delta = -1
    } else {
      if (event.key === 'ArrowRight') delta = rtl ? -1 : 1
      else if (event.key === 'ArrowLeft') delta = rtl ? 1 : -1
    }

    let nextIndex = -1
    if (delta !== 0) nextIndex = currentIndex + delta
    else if (event.key === 'Home') nextIndex = 0
    else if (event.key === 'End') nextIndex = items.length - 1
    else return

    event.preventDefault()
    const wrapped = (nextIndex + items.length) % items.length
    const nextButton = items[wrapped]
    if (!nextButton) return
    syncTabStops(nextButton)
    nextButton.focus()
  }

  const observer = new MutationObserver(() => syncTabStops(document.activeElement))
  observer.observe(bar, { childList: true, subtree: true })

  syncTabStops()
  bar.addEventListener('focusin', onFocusIn)
  bar.addEventListener('keydown', onKeyDown)
  return () => {
    observer.disconnect()
    bar.removeEventListener('focusin', onFocusIn)
    bar.removeEventListener('keydown', onKeyDown)
  }
}
