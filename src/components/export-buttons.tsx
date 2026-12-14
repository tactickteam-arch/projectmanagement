import { Download, FileText } from "lucide-react";
import { Button } from "@/components/ui/button";

/** "Excel" and "PDF" downloads of the same report (14 Dec 2026: "PDF & Excel"). `href` without ?format. */
export function ExportButtons({ href, excelLabel = "Export to Excel", pdfLabel = "PDF" }: { href: string; excelLabel?: string; pdfLabel?: string }) {
  const url = (format: string) => `${href}${href.includes("?") ? "&" : "?"}format=${format}`;
  return (
    <div className="flex flex-wrap gap-2">
      <Button asChild variant="outline" size="sm">
        <a href={url("xlsx")}>
          <Download className="size-4" /> {excelLabel}
        </a>
      </Button>
      <Button asChild variant="outline" size="sm">
        <a href={url("pdf")}>
          <FileText className="size-4" /> {pdfLabel}
        </a>
      </Button>
    </div>
  );
}
