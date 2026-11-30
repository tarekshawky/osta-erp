import { parseBlocks, type Block } from "@/lib/cms/blocks";

type Review = { consent?: string; name?: string; text?: { en?: string; ar?: string } };
type Figure = { value?: string; source?: string };

// Everything in a block's settings travels inside the page's code, where anyone can read it, even when the page does not draw
// it. So what visitors must not see is removed here, on the server: a review the customer has not agreed to, a figure with
// no source, and the source notes themselves (the website only needs to know that one exists).
export function forVisitors(block: Block): Block {
  if (block.type !== "homeSection") return block;
  const p = block.props as { kind?: string; reviews?: Review[]; figures?: Figure[] };
  const reviews = p.kind === "reviews" ? (p.reviews ?? []).filter((r) => r.consent === "yes" && !!r.name?.trim() && !!(r.text?.en?.trim() || r.text?.ar?.trim())) : [];
  const figures = p.kind === "why" ? (p.figures ?? []).filter((f) => !!f.value?.trim() && !!f.source?.trim()).map((f) => ({ ...f, source: "recorded" })) : [];
  return { ...block, props: { ...block.props, reviews, figures } };
}

// The blocks stored on a blog post / service page, or [] when there are none or they are no longer valid
// (an invalid body is never sent to the public site).
export function publicBlocks(raw: unknown) {
  const parsed = parseBlocks(raw ?? []);
  return parsed.ok ? parsed.blocks.map(forVisitors) : [];
}
