const DEFAULT_DELAYS = [0, 0.16, 0.32, 0.1, 0.26, 0.42, 0.18]
const DEFAULT_HEIGHTS = [12, 22, 16, 26, 18, 24, 14]

export default function ChakraWaveBars({
  bars = 7,
  color = '#8AE9FF',
  className = '',
}) {
  return (
    <span
      className={`inline-flex items-center gap-[3px] ${className}`}
      aria-hidden="true"
    >
      {Array.from({ length: bars }).map((_, idx) => (
        <span
          key={idx}
          className="cv6-wavebar inline-block w-[3px]"
          style={{
            height: `${DEFAULT_HEIGHTS[idx % DEFAULT_HEIGHTS.length]}px`,
            backgroundColor: color,
            animationDelay: `${DEFAULT_DELAYS[idx % DEFAULT_DELAYS.length]}s`,
          }}
        />
      ))}
    </span>
  )
}
