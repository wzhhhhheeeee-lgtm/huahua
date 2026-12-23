import { computed, reactive, type Ref } from 'vue'
import type { NormalizedCropRect } from '../renderer/Pixelizer'

export function useCropDrag(
  sourceImgRef: Ref<HTMLImageElement | null>,
  cropRect: Ref<NormalizedCropRect | null>,
  onCommit: (rect: NormalizedCropRect) => void,
) {
  const cropDrag = reactive({
    active: false,
    startX: 0,
    startY: 0,
    endX: 0,
    endY: 0,
  })

  const visibleCropStyle = computed(() => {
    const rect = cropDrag.active
      ? {
          x: Math.min(cropDrag.startX, cropDrag.endX),
          y: Math.min(cropDrag.startY, cropDrag.endY),
          w: Math.abs(cropDrag.endX - cropDrag.startX),
          h: Math.abs(cropDrag.endY - cropDrag.startY),
        }
      : cropRect.value
    if (!rect || rect.w < 0.02 || rect.h < 0.02) return null
    return {
      left: `${(rect.x * 100).toFixed(2)}%`,
      top: `${(rect.y * 100).toFixed(2)}%`,
      width: `${(rect.w * 100).toFixed(2)}%`,
      height: `${(rect.h * 100).toFixed(2)}%`,
    }
  })

  function pointerToNormalized(event: PointerEvent): { nx: number; ny: number } | null {
    const img = sourceImgRef.value
    if (!img) return null
    const rect = img.getBoundingClientRect()
    if (rect.width <= 0 || rect.height <= 0) return null
    return {
      nx: Math.max(0, Math.min(1, (event.clientX - rect.left) / rect.width)),
      ny: Math.max(0, Math.min(1, (event.clientY - rect.top) / rect.height)),
    }
  }

  function onCropPointerDown(event: PointerEvent): void {
    const target = event.currentTarget as HTMLElement | null
    const pos = pointerToNormalized(event)
    if (!target || !pos) return
    target.setPointerCapture(event.pointerId)
    cropDrag.active = true
    cropDrag.startX = pos.nx
    cropDrag.startY = pos.ny
    cropDrag.endX = pos.nx
    cropDrag.endY = pos.ny
  }

  function onCropPointerMove(event: PointerEvent): void {
    if (!cropDrag.active) return
    const pos = pointerToNormalized(event)
    if (!pos) return
    cropDrag.endX = pos.nx
    cropDrag.endY = pos.ny
  }

  function onCropPointerUp(event: PointerEvent): void {
    if (!cropDrag.active) return
    const target = event.currentTarget as HTMLElement | null
    if (target?.hasPointerCapture(event.pointerId)) {
      target.releasePointerCapture(event.pointerId)
    }
    const x = Math.min(cropDrag.startX, cropDrag.endX)
    const y = Math.min(cropDrag.startY, cropDrag.endY)
    const w = Math.abs(cropDrag.endX - cropDrag.startX)
    const h = Math.abs(cropDrag.endY - cropDrag.startY)
    cropDrag.active = false
    if (w >= 0.08 && h >= 0.08) onCommit({ x, y, w, h })
  }

  return {
    visibleCropStyle,
    onCropPointerDown,
    onCropPointerMove,
    onCropPointerUp,
  }
}
