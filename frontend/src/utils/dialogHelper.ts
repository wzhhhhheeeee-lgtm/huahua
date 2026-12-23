let supportsDisplayTransition: boolean | undefined

export function canTransitionDisplay(): boolean {
  if (supportsDisplayTransition !== undefined) return supportsDisplayTransition
  if (typeof window === 'undefined' || !window.CSS?.supports?.('transition-behavior', 'allow-discrete') || !document.body) {
    return false
  }
  const probe = document.createElement('div')
  probe.style.cssText = 'transition: display 1s allow-discrete !important; display: block;'
  document.body.appendChild(probe)
  getComputedStyle(probe).display
  probe.style.display = 'none'
  supportsDisplayTransition = getComputedStyle(probe).display === 'block'
  probe.remove()
  return supportsDisplayTransition
}

export function supportsTopLayerExit(): boolean {
  if (typeof window === 'undefined') return false
  return Boolean(window.CSS?.supports?.('overlay', 'auto')) && canTransitionDisplay()
}

export function openModalDialog(dialog: HTMLDialogElement | null): void {
  if (!dialog) return
  dialog.removeAttribute('data-closing')
  if (!dialog.open) dialog.showModal()
}

export async function closeModalDialog(dialog: HTMLDialogElement | null): Promise<void> {
  if (!dialog || !dialog.open) return
  if (!supportsTopLayerExit()) {
    dialog.setAttribute('data-closing', '')
    const animations = dialog.getAnimations({ subtree: true })
    if (animations.length > 0) {
      await Promise.race([
        Promise.allSettled(animations.map((anim) => anim.finished)),
        new Promise((resolve) => window.setTimeout(resolve, 350)),
      ])
    }
    if (!dialog.hasAttribute('data-closing')) return
    dialog.removeAttribute('data-closing')
  }
  if (dialog.open) dialog.close()
}

export function installDialogControls(
  dialog: HTMLDialogElement | null,
  lightDismiss = true,
): () => void {
  if (!dialog) return () => undefined
  const controller = new AbortController()
  const { signal } = controller

  dialog.addEventListener(
    'cancel',
    (event) => {
      if (supportsTopLayerExit()) return
      event.preventDefault()
      void closeModalDialog(dialog)
    },
    { signal },
  )

  if (lightDismiss && !('closedBy' in HTMLDialogElement.prototype)) {
    let pressedOutside = false
    const outside = (event: PointerEvent): boolean => {
      const rect = dialog.getBoundingClientRect()
      return (
        event.clientX < rect.left ||
        event.clientX > rect.right ||
        event.clientY < rect.top ||
        event.clientY > rect.bottom
      )
    }
    dialog.addEventListener('pointerdown', (e) => { pressedOutside = outside(e) }, { signal })
    dialog.addEventListener(
      'pointerup',
      (e) => {
        if (pressedOutside && outside(e)) void closeModalDialog(dialog)
      },
      { signal },
    )
  }

  return () => controller.abort()
}

export function installDialogLightDismiss(dialog: HTMLDialogElement | null): () => void {
  return installDialogControls(dialog, true)
}
