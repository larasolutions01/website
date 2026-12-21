/**
 * Partners and clients shown on the Our Work page (/work), each linking to
 * their own website. Add entries only with the partner's permission, and
 * describe them only with what they say about themselves. Logos are optional:
 * place the file in /public/partners and set `logo`; without one, a name
 * mark is drawn.
 */
export interface Partner {
  name: string;
  /** Their official website — opens in a new tab. */
  url: string;
  /** Their own tagline, quoted from their site. */
  tagline?: string;
  /** One or two sentences, from their own description. */
  description: string;
  /** What they do, as their site lists it. */
  services?: string[];
  /** Short letters for the name mark when there is no logo. */
  initials?: string;
  logo?: string; // e.g. "/partners/acme.svg"
  /** The logo file's pixel size, so it keeps its shape. */
  logoWidth?: number;
  logoHeight?: number;
  sector?: string;
}

export const partners: Partner[] = [
  {
    name: "AKS Logistics",
    url: "https://www.akslogistics.net/",
    tagline: "Success Through Service",
    description:
      "A logistics partner that moves freight by road, air and sea, connects it with warehousing and distribution, and keeps customers informed at every milestone.",
    services: ["Road freight", "Air freight", "Ocean freight", "Warehousing & distribution", "Last-mile delivery", "Supply chain management"],
    initials: "AKS",
    // From akslogistics.net, used with AKS Logistics' agreement.
    logo: "/partners/aks-logistics.webp",
    logoWidth: 640,
    logoHeight: 468,
    sector: "Logistics",
  },
];
