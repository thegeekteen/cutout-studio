/** What an editor still had to save when it was closed, by picture or sheet. */
const closing = new Map<string, Promise<unknown>>()

export function closes(id: string, saving: Promise<unknown>) {
  const all: Promise<unknown> = Promise.allSettled([closing.get(id), saving]).then(() => { if (closing.get(id) === all) closing.delete(id) })
  closing.set(id, all)
}
/** For what is opened next: it would read the old version before this. */
export const whenClosed = (id: string) => closing.get(id)
