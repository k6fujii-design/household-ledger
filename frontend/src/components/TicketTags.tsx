import type { Tag } from "../types";

export function TicketTags({ tagIds, tags }: { tagIds?: string[]; tags: Tag[] }) {
  if (!tagIds?.length) return null;

  return (
    <div className="ticket-tags">
      {tags.filter((tag) => tagIds.includes(tag.id)).map((tag) => <span key={tag.id}>#{tag.name}</span>)}
    </div>
  );
}
