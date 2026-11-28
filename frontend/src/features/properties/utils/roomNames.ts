/**
 * Names for `count` new rooms.
 *  - start "100"      -> 100, 101, 102 …
 *  - start "Room 201" -> Room 201, Room 202 …
 *  - start "A-09"     -> A-09, A-10 … (keeps leading zeros)
 *  - start "Lake View" (no number) -> Lake View, Lake View 2 …
 *  - no start         -> "<type> 1", "<type> 2" … (or just the type for a single room)
 */
export function generateRoomNames(count: number, type: string, start?: string): string[] {
    const n = Math.max(0, Math.floor(count))
    const from = (start ?? '').trim()
    if (!from) {
        if (n === 1) return [type]
        return Array.from({ length: n }, (_, i) => `${type} ${i + 1}`)
    }
    const match = from.match(/^(.*?)(\d+)$/)
    if (!match) return Array.from({ length: n }, (_, i) => (i === 0 ? from : `${from} ${i + 1}`))
    const [, prefix, digits] = match
    const first = Number(digits)
    return Array.from({ length: n }, (_, i) => `${prefix}${String(first + i).padStart(digits.length, '0')}`)
}

/** "100 … 103" style preview of a list of room names. */
export const previewNames = (names: string[]) =>
    names.length <= 4 ? names.join(', ') : `${names[0]}, ${names[1]} … ${names[names.length - 1]}`
