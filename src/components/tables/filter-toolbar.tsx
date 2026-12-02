import { Search, ArrowUpDown, ListFilter, Target } from "lucide-react";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";

export const INDICATOR_CATEGORIES = [
  "Consultant",
  "Former principal",
  "Director",
  "Owner",
  "Trustee",
  "Education entrepreneur",
  "School-network professional",
  "Multi-school professional",
  "School decision-maker relationships",
];

interface FilterToolbarProps {
  searchQuery: string;
  onSearchChange: (query: string) => void;
  searchPlaceholder?: string;
  sortBy?: string;
  onSortChange?: (sort: string) => void;
  sortOptions?: { value: string; label: string }[];
  categoryFilter?: string;
  onCategoryChange?: (category: string) => void;
  relevanceFilter?: string;
  onRelevanceChange?: (relevance: string) => void;
}

export function FilterToolbar({
  searchQuery,
  onSearchChange,
  searchPlaceholder = "Search...",
  sortBy,
  onSortChange,
  sortOptions,
  categoryFilter,
  onCategoryChange,
  relevanceFilter,
  onRelevanceChange,
}: FilterToolbarProps) {
  return (
    <div className="flex flex-wrap items-center gap-2.5">
      {/* Search Input */}
      <div className="relative min-w-[200px] flex-1 sm:max-w-xs">
        <Search className="pointer-events-none absolute left-3 top-1/2 size-3.5 -translate-y-1/2 text-muted-foreground" />
        <Input
          value={searchQuery}
          onChange={(e) => onSearchChange(e.target.value)}
          placeholder={searchPlaceholder}
          className="h-9 pl-8 text-xs"
        />
      </div>

      {/* Category Filter */}
      {categoryFilter !== undefined && onCategoryChange ? (
        <Select value={categoryFilter} onValueChange={onCategoryChange}>
          <SelectTrigger className="h-9 w-[170px] text-xs">
            <ListFilter className="mr-1.5 size-3.5 text-muted-foreground" />
            <SelectValue placeholder="Category" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All Categories</SelectItem>
            {INDICATOR_CATEGORIES.map((cat) => (
              <SelectItem key={cat} value={cat}>
                {cat}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      ) : null}

      {/* Relevance Tier Filter */}
      {relevanceFilter !== undefined && onRelevanceChange ? (
        <Select value={relevanceFilter} onValueChange={onRelevanceChange}>
          <SelectTrigger className="h-9 w-[150px] text-xs">
            <Target className="mr-1.5 size-3.5 text-muted-foreground" />
            <SelectValue placeholder="Score tier" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All Relevance</SelectItem>
            <SelectItem value="high">High (75+)</SelectItem>
            <SelectItem value="medium">Medium (50–74)</SelectItem>
            <SelectItem value="low">Low (&lt;50)</SelectItem>
            <SelectItem value="unavailable">Unscored</SelectItem>
          </SelectContent>
        </Select>
      ) : null}

      {/* Sort By */}
      {sortBy !== undefined && onSortChange && sortOptions ? (
        <Select value={sortBy} onValueChange={onSortChange}>
          <SelectTrigger className="h-9 w-[145px] text-xs">
            <ArrowUpDown className="mr-1.5 size-3.5 text-muted-foreground" />
            <SelectValue placeholder="Sort order" />
          </SelectTrigger>
          <SelectContent>
            {sortOptions.map((opt) => (
              <SelectItem key={opt.value} value={opt.value}>
                {opt.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      ) : null}
    </div>
  );
}
