import { useState } from "react";
import { CheckCircle2, RotateCcw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription,
  AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog";

export const DoneTick = ({ children }: { children: React.ReactNode }) => (
  <span className="inline-flex items-center gap-1.5 text-base font-medium text-green-800">
    <CheckCircle2 className="h-5 w-5" aria-hidden="true" />{children}
  </span>
);

/** "Run again" for something already done: one confirmation that says it uses AI credits. */
export function RunAgainButton({ title, description, onConfirm, disabled }: {
  title: string; description: string; onConfirm: () => void; disabled?: boolean;
}) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button type="button" variant="outline" className="min-h-11" disabled={disabled} onClick={() => setOpen(true)}>Run again</Button>
      <AlertDialog open={open} onOpenChange={setOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{title}</AlertDialogTitle>
            <AlertDialogDescription className="text-base">{description}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel className="min-h-11">Cancel</AlertDialogCancel>
            <AlertDialogAction className="min-h-11" onClick={onConfirm}>Run again</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}

const WORD = "REWRITE";

/** Superadmin "rerun everything": the confirm button stays locked until REWRITE is typed. */
export function RewriteAllButton({ label, title, description, onConfirm, disabled }: {
  label: string; title: string; description: string; onConfirm: () => void; disabled?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [typed, setTyped] = useState("");
  const close = (o: boolean) => { setOpen(o); if (!o) setTyped(""); };
  return (
    <>
      <Button type="button" variant="outline" className="min-h-11" disabled={disabled} onClick={() => setOpen(true)}>
        <RotateCcw className="mr-2 h-4 w-4" aria-hidden="true" />{label}
      </Button>
      <AlertDialog open={open} onOpenChange={close}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{title}</AlertDialogTitle>
            <AlertDialogDescription className="text-base">{description}</AlertDialogDescription>
          </AlertDialogHeader>
          <div className="space-y-1">
            <Label htmlFor="rewrite-word" className="text-sm">Type {WORD} to confirm</Label>
            <Input id="rewrite-word" className="min-h-11" value={typed} onChange={(e) => setTyped(e.target.value)} autoComplete="off" />
          </div>
          <AlertDialogFooter>
            <AlertDialogCancel className="min-h-11">Cancel</AlertDialogCancel>
            <Button type="button" className="min-h-11" disabled={typed.trim() !== WORD} onClick={() => { close(false); onConfirm(); }}>{label}</Button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
