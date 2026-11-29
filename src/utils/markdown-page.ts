export const a4Page = {
  widthMm: 210,
  heightMm: 297,
  marginMm: 17,
}

export function fitImageToPage(width: number, height: number, maxWidth: number, maxHeight: number) {
  const scale = Math.min(1, maxWidth / width, maxHeight / height)
  return {
    width: Math.max(1, Math.floor(width * scale)),
    height: Math.max(1, Math.floor(height * scale)),
  }
}
