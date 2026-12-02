import type { DiscoveryDataset } from "@/lib/discovery-model";

/**
 * Clearly labelled demonstration dataset for EDXSO.
 * Complies with rule: "Clearly label all demonstration data. Never imply unsupported direct LinkedIn search or fabricate live connections."
 */
export const DEMO_DATASET: DiscoveryDataset = {
  posts: [
    {
      id: "demo-post-1",
      url: "https://www.linkedin.com/posts/dr-sarah-jenkins-curriculum-adoption-k12",
      author: "Dr. Sarah Jenkins",
      publishedAt: "2026-11-24T14:30:00Z",
      snippet:
        "[DEMO DATA] District-level STEM curriculum pilots across 42 academy trust schools revealed that vendor responsiveness during procurement evaluation is the #1 predictor of contract renewal. What are your criteria for evaluating new K12 curriculum partners this quarter?",
      phrase: "K12 B2B Sales",
      source: "Demonstration Dataset (Labelled Sample)",
    },
    {
      id: "demo-post-2",
      url: "https://www.linkedin.com/posts/marcus-vance-school-procurement-edtech-budgets",
      author: "Marcus Vance",
      publishedAt: "2026-11-22T09:15:00Z",
      snippet:
        "[DEMO DATA] The fiscal 2027 school board budgeting cycle has begun early. Chief Financial Officers and Multi-Academy Trust CEOs are prioritizing consolidated platforms over fragmented single-point SaaS. EdTech sales reps: are you pitching individual teachers or senior leadership teams?",
      phrase: "K12 B2B Sales",
      source: "Demonstration Dataset (Labelled Sample)",
    },
    {
      id: "demo-post-3",
      url: "https://www.linkedin.com/posts/elena-rostova-governance-k12-capital-allocation",
      author: "Elena Rostova",
      publishedAt: "2026-11-19T16:45:00Z",
      snippet:
        "[DEMO DATA] As school trustees and board members, we see hundreds of unsolicited vendor pitches. The few that make it to our procurement agenda share one attribute: clear third-party evidence of learning impact and safeguarding accreditation.",
      phrase: "K12 B2B Sales",
      source: "Demonstration Dataset (Labelled Sample)",
    },
    {
      id: "demo-post-4",
      url: "https://www.linkedin.com/posts/david-chen-independent-schools-enterprise-sales",
      author: "David Chen",
      publishedAt: "2026-11-17T11:20:00Z",
      snippet:
        "[DEMO DATA] Heading up commercial strategy across 18 international schools taught me that B2B edtech providers frequently underestimate the role of alumni trustees and advisory councils in multi-million dollar software decisions.",
      phrase: "K12 B2B Sales",
      source: "Demonstration Dataset (Labelled Sample)",
    },
    {
      id: "demo-post-5",
      url: "https://www.linkedin.com/posts/priya-patel-school-leadership-transformation",
      author: "Priya Patel",
      publishedAt: "2026-11-14T08:00:00Z",
      snippet:
        "[DEMO DATA] Former headteachers and executive principals transitioning into education consulting: how do you guide founders through public school procurement compliance and board approvals without losing momentum?",
      phrase: "K12 B2B Sales",
      source: "Demonstration Dataset (Labelled Sample)",
    },
  ],
  commenters: [
    {
      id: "demo-person-1",
      name: "Dr. Alistair Finch [DEMO]",
      profileUrl: "https://www.linkedin.com/in/dr-alistair-finch-demo",
      currentRole: "Managing Partner & K12 Strategy Advisor",
      organization: "Apex Education Consultancy (Former Principal)",
      location: "London, UK",
      indicators: [
        "Consultant",
        "Former principal",
        "School-network professional",
        "School decision-maker relationships",
      ],
      relevanceScore: 94,
      rationale:
        "Served 11 years as Executive Headteacher across 6 academies; now advises 25+ trust boards on curriculum and digital procurement. Highest-tier decision influence.",
      confidence: "High (Multi-post verified)",
    },
    {
      id: "demo-person-2",
      name: "Helena Thorne [DEMO]",
      profileUrl: "https://www.linkedin.com/in/helena-thorne-trustee-demo",
      currentRole: "Trustee & Chair of Finance Committee",
      organization: "Beacon Multi-Academy Trust (14 Schools)",
      location: "Manchester, UK",
      indicators: [
        "Trustee",
        "Director",
        "Multi-school professional",
        "School decision-maker relationships",
      ],
      relevanceScore: 91,
      rationale:
        "Direct signatory authority on capital allocation and enterprise EdTech contracts above £100k. Actively engages on vendor evaluation criteria.",
      confidence: "High (Direct Governance)",
    },
    {
      id: "demo-person-3",
      name: "Raymond Chen [DEMO]",
      profileUrl: "https://www.linkedin.com/in/raymond-chen-edtech-demo",
      currentRole: "Founder & Education Entrepreneur",
      organization: "OmniLearn Labs (Former District Director)",
      location: "Austin, TX, USA",
      indicators: ["Education entrepreneur", "Director", "School-network professional"],
      relevanceScore: 88,
      rationale:
        "Scaled B2B assessment platforms across 120 US school districts; maintains direct relationships with state procurement directors.",
      confidence: "High (Demonstrated Track Record)",
    },
    {
      id: "demo-person-4",
      name: "Dame Margaret Sterling [DEMO]",
      profileUrl: "https://www.linkedin.com/in/dame-margaret-sterling-demo",
      currentRole: "Non-Executive Director & Senior Education Advisor",
      organization: "National Governance Association",
      location: "Birmingham, UK",
      indicators: ["Director", "Trustee", "Consultant", "School decision-maker relationships"],
      relevanceScore: 86,
      rationale:
        "Advises Department for Education working groups on school commercial frameworks and trust consolidation.",
      confidence: "High (National Policy & Governance)",
    },
    {
      id: "demo-person-5",
      name: "Julian Morais [DEMO]",
      profileUrl: "https://www.linkedin.com/in/julian-morais-director-demo",
      currentRole: "Executive Director of Operations & IT",
      organization: "Horizon Global Schools Group (8 Campuses)",
      location: "Dubai, UAE",
      indicators: ["Director", "Owner", "Multi-school professional"],
      relevanceScore: 82,
      rationale:
        "Oversees enterprise LMS and analytics stack across international schools; sets RFP criteria for cross-campus software vendors.",
      confidence: "Medium (International Trust)",
    },
    {
      id: "demo-person-6",
      name: "Claire Beauchamp [DEMO]",
      profileUrl: "https://www.linkedin.com/in/claire-beauchamp-demo",
      currentRole: "Independent Education Consultant & Former Principal",
      organization: "Beauchamp K12 Advisory",
      location: "Chicago, IL, USA",
      indicators: ["Consultant", "Former principal", "School decision-maker relationships"],
      relevanceScore: 79,
      rationale:
        "Former public high school principal of 14 years. Mentors newly appointed superintendents and chairs vendor review committees.",
      confidence: "High (Leadership Precedent)",
    },
    {
      id: "demo-person-7",
      name: "Tobias Kroll [DEMO]",
      profileUrl: "https://www.linkedin.com/in/tobias-kroll-owner-demo",
      currentRole: "Co-Owner & Board President",
      organization: "Kroll Preparatory Academies",
      location: "Toronto, Canada",
      indicators: ["Owner", "Director", "Multi-school professional"],
      relevanceScore: 76,
      rationale:
        "Co-owner of private school network comprising 4 campuses with 3,200 students. Direct decision-maker on institution-wide SaaS adoptions.",
      confidence: "Medium (Private Independent)",
    },
    {
      id: "demo-person-8",
      name: "Anita Varma [DEMO]",
      profileUrl: "https://www.linkedin.com/in/anita-varma-network-demo",
      currentRole: "Head of Digital Transformation & School Networks",
      organization: "Central Learning Alliance",
      location: "Leeds, UK",
      indicators: ["School-network professional", "Multi-school professional"],
      relevanceScore: 71,
      rationale:
        "Coordinates pilot evaluations across 22 primary schools. Key influencer in funneling vendor proposals to board review.",
      confidence: "Medium (Operational Lead)",
    },
    {
      id: "demo-person-9",
      name: "Gareth Owens [DEMO]",
      profileUrl: "https://www.linkedin.com/in/gareth-owens-edconsult-demo",
      currentRole: "Senior Commercial Bid Consultant",
      organization: "K12 Procurement Partners",
      location: "Bristol, UK",
      indicators: ["Consultant", "School decision-maker relationships"],
      relevanceScore: 68,
      rationale:
        "Writes statutory tender responses for education suppliers aiming at multi-year frameworks; possesses deep insight into school evaluation scoring.",
      confidence: "Medium (Commercial Advisor)",
    },
    {
      id: "demo-person-10",
      name: "Sophie Dubois [DEMO]",
      profileUrl: "https://www.linkedin.com/in/sophie-dubois-entrepreneur-demo",
      currentRole: "EdTech Venture Mentor & Former School Trustee",
      organization: "EdImpact Ventures",
      location: "Paris, France / London, UK",
      indicators: ["Education entrepreneur", "Trustee"],
      relevanceScore: 64,
      rationale:
        "Bridges venture capital and school foundation trusts; facilitates strategic introductions between B2B founders and school board chairs.",
      confidence: "Medium (Ecosystem Connector)",
    },
    {
      id: "demo-person-11",
      name: "Liam O'Connor [DEMO]",
      profileUrl: "https://www.linkedin.com/in/liam-oconnor-network-demo",
      currentRole: "Regional Curriculum Coordinator",
      organization: "St. Jude Educational Trust",
      location: "Dublin, Ireland",
      indicators: ["School-network professional"],
      relevanceScore: 52,
      rationale:
        "Evaluates STEM and literacy curriculum packages for 9 regional schools; provides feedback directly to Trust Executive Council.",
      confidence: "Low (Regional Coordinator)",
    },
    {
      id: "demo-person-12",
      name: "Chloe Vance [DEMO]",
      profileUrl: "https://www.linkedin.com/in/chloe-vance-research-demo",
      currentRole: "Education Policy Analyst",
      organization: "Centre for School Governance Studies",
      location: "Oxford, UK",
      indicators: ["School decision-maker relationships"],
      relevanceScore: 44,
      rationale:
        "Researches procurement transparency trends. Has broad professional network across school heads but lacks direct budget allocation authority.",
      confidence: "Low (Academic/Policy Context)",
    },
  ],
  relationships: [
    // Post 1 connections (Curriculum adoption)
    { postId: "demo-post-1", commenterId: "demo-person-1" },
    { postId: "demo-post-1", commenterId: "demo-person-2" },
    { postId: "demo-post-1", commenterId: "demo-person-6" },
    { postId: "demo-post-1", commenterId: "demo-person-8" },
    { postId: "demo-post-1", commenterId: "demo-person-11" },

    // Post 2 connections (Procurement & Edtech budgets)
    { postId: "demo-post-2", commenterId: "demo-person-1" },
    { postId: "demo-post-2", commenterId: "demo-person-2" },
    { postId: "demo-post-2", commenterId: "demo-person-3" },
    { postId: "demo-post-2", commenterId: "demo-person-5" },
    { postId: "demo-post-2", commenterId: "demo-person-9" },

    // Post 3 connections (School trustees & board approvals)
    { postId: "demo-post-3", commenterId: "demo-person-2" },
    { postId: "demo-post-3", commenterId: "demo-person-4" },
    { postId: "demo-post-3", commenterId: "demo-person-7" },
    { postId: "demo-post-3", commenterId: "demo-person-10" },

    // Post 4 connections (Independent & international schools)
    { postId: "demo-post-4", commenterId: "demo-person-3" },
    { postId: "demo-post-4", commenterId: "demo-person-5" },
    { postId: "demo-post-4", commenterId: "demo-person-7" },
    { postId: "demo-post-4", commenterId: "demo-person-12" },

    // Post 5 connections (Former principals & leadership transition)
    { postId: "demo-post-5", commenterId: "demo-person-1" },
    { postId: "demo-post-5", commenterId: "demo-person-4" },
    { postId: "demo-post-5", commenterId: "demo-person-6" },
    { postId: "demo-post-5", commenterId: "demo-person-9" },
    { postId: "demo-post-5", commenterId: "demo-person-10" },
  ],
};
