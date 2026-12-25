// Minimum type surface used by the shared web transport. These are type-only.
interface MediaStreamTrack {}

interface MediaStream {
  getTracks(): MediaStreamTrack[];
}
