export interface LoadedImageBuffer {
  data: Uint8ClampedArray
  width: number
  height: number
  previewUrl: string
}

export async function loadImageFileToRgba(
  file: File,
  maxDim = 320,
): Promise<LoadedImageBuffer> {
  if (!file.type.startsWith('image/')) {
    throw new Error('请选择 PNG、JPG、WebP 或 GIF 图片文件')
  }
  const previewUrl = URL.createObjectURL(file)
  try {
    const img = await decodeImage(previewUrl)
    const srcW = Math.max(1, img.naturalWidth || img.width)
    const srcH = Math.max(1, img.naturalHeight || img.height)
    const scale = Math.min(1, maxDim / Math.max(srcW, srcH))
    const width = Math.max(1, Math.round(srcW * scale))
    const height = Math.max(1, Math.round(srcH * scale))

    const canvas = document.createElement('canvas')
    canvas.width = width
    canvas.height = height
    const ctx = canvas.getContext('2d')
    if (!ctx) throw new Error('无法创建图像处理画布')
    ctx.clearRect(0, 0, width, height)
    ctx.imageSmoothingEnabled = scale < 1
    ctx.imageSmoothingQuality = 'high'
    ctx.drawImage(img, 0, 0, width, height)
    const imageData = ctx.getImageData(0, 0, width, height)
    return { data: imageData.data, width, height, previewUrl }
  } catch (error) {
    URL.revokeObjectURL(previewUrl)
    throw error
  }
}

function decodeImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image()
    img.onload = () => resolve(img)
    img.onerror = () => reject(new Error('图片解码失败，请换一张图片重试'))
    img.src = src
  })
}
