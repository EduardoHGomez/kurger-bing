import { Status } from "@/components/status";
import { Card, CardAction, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Application, display, labels } from "@/lib/api";

export function Answers({ a }: { a?: Application }) {
  return (
    <Card>
      <CardHeader>
        <CardTitle>Answers</CardTitle>
        {a && (
          <CardAction>
            <Status a={a} />
          </CardAction>
        )}
      </CardHeader>
      <CardContent>
        <dl className="grid gap-3 text-sm">
          {Object.entries(labels)
            .slice(0, 10)
            .map(([k, v]) => (
              <div key={k} className="flex justify-between gap-4">
                <dt className="text-muted-foreground">{v}</dt>
                <dd className="text-right first-letter:uppercase">{display(a?.details[k])}</dd>
              </div>
            ))}
        </dl>
      </CardContent>
    </Card>
  );
}
