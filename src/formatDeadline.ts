export function formatDeadline(deadline: number): string {
  const date = new Date(deadline * 1000)
  const pad = (value: number) => String(value).padStart(2, "0")

  return `${pad(date.getDate())}.${pad(date.getMonth() + 1)}.${date.getFullYear()}`
    + ` - ${pad(date.getHours())}:${pad(date.getMinutes())}`
}
