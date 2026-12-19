declare const packs: {
  id: string;
  name: string;
  tagline: string;
  description: string;
  hero?: boolean;
  pages: {
    title: string;
    links: string[];
    paragraphs: string[];
    sources: {
      title: string;
      url: string;
      publisher: string;
      year: number;
      evidence: string;
      publicExcerpt?: boolean;
    }[];
  }[];
}[];

export = packs;
