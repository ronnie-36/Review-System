import { useState } from "react";

// Media comes with several gateway URLs for the same IPFS content. Start with the first and move
// to the next whenever one fails to load.
export default function useFallbackUrl(item) {
  const urls = item?.urls?.length ? item.urls : [item?.url].filter(Boolean);
  const [index, setIndex] = useState(0);
  const onError = () => setIndex((i) => (i + 1 < urls.length ? i + 1 : i));
  return [urls[index], onError];
}
