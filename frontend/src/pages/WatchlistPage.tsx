import { useState } from "react";
import { Link } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ShieldBan, Trash2 } from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { EmptyState } from "@/components/ui/empty-state";
import { ErrorState } from "@/components/ui/error-state";
import { Skeleton } from "@/components/ui/skeleton";
import { api } from "@/lib/api";

const IBAN_RE = /^TR\d{24}$/;

export default function WatchlistPage() {
  const queryClient = useQueryClient();
  const [iban, setIban] = useState("");
  const [reason, setReason] = useState("");

  const { data, isLoading, error, refetch } = useQuery({
    queryKey: ["watchlist"],
    queryFn: () => api.listWatchlist(),
    retry: false,
  });

  const invalidate = () => {
    void queryClient.invalidateQueries({ queryKey: ["watchlist"] });
    void queryClient.invalidateQueries({ queryKey: ["case"] });
  };

  const add = useMutation({
    mutationFn: () =>
      api.addToWatchlist({ iban: iban.replace(/\s/g, "").toUpperCase(), reason: reason || null, added_by: "analist" }),
    onSuccess: () => {
      setIban("");
      setReason("");
      invalidate();
    },
  });

  const remove = useMutation({
    mutationFn: (target: string) => api.removeFromWatchlist(target),
    onSuccess: invalidate,
  });

  const normalized = iban.replace(/\s/g, "").toUpperCase();
  const ibanValid = IBAN_RE.test(normalized);

  return (
    <div className="p-6 space-y-6 animate-fade-in max-w-4xl">
      <div>
        <h1 className="text-xl font-bold text-slate-100">İzleme Listesi</h1>
        <p className="mt-1 text-xs text-slate-500">
          Listedeki bir IBAN gönderen ya da alıcı olarak işleme girdiğinde KPN-110 tetiklenir ve
          alarm model skorundan bağımsız olarak açılır. Liste hesap (IBAN) bazlıdır; isim bazlı
          yaptırım taraması kapsam dışıdır.
        </p>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Listeye ekle</CardTitle>
        </CardHeader>
        <CardContent>
          <form
            className="flex flex-wrap items-end gap-3"
            onSubmit={(e) => {
              e.preventDefault();
              if (ibanValid) add.mutate();
            }}
          >
            <label className="flex-1 min-w-[260px] space-y-1">
              <span className="text-[11px] text-slate-500">IBAN</span>
              <Input
                value={iban}
                onChange={(e) => setIban(e.target.value)}
                placeholder="TR00 0000 0000 0000 0000 0000 00"
                className="font-mono"
              />
            </label>
            <label className="flex-1 min-w-[220px] space-y-1">
              <span className="text-[11px] text-slate-500">Gerekçe (isteğe bağlı)</span>
              <Input value={reason} onChange={(e) => setReason(e.target.value)} maxLength={500} />
            </label>
            <Button type="submit" variant="primary" disabled={!ibanValid || add.isPending}>
              Ekle
            </Button>
          </form>
          {iban && !ibanValid && (
            <p className="mt-2 text-[11px] text-warning">IBAN biçimi: TR + 24 rakam.</p>
          )}
          {add.error && (
            <p className="mt-2 text-[11px] text-danger">{(add.error as Error).message}</p>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Listedeki hesaplar</CardTitle>
          <p className="mt-1 text-[11px] text-slate-500">
            {data ? `${data.total} kayıt` : "Kaynak: /api/v1/watchlist"}
          </p>
        </CardHeader>
        <CardContent>
          {isLoading ? (
            <Skeleton className="h-24 rounded-xl" />
          ) : error ? (
            <ErrorState
              title="İzleme listesi yüklenemedi"
              detail={(error as Error).message}
              onRetry={() => void refetch()}
            />
          ) : !data || data.items.length === 0 ? (
            <EmptyState icon={ShieldBan} title="Liste boş" hint="Yukarıdan IBAN ekleyebilirsiniz." />
          ) : (
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-slate-800 text-xs uppercase tracking-wide text-slate-500">
                  {["IBAN", "Liste", "Gerekçe", "Ekleyen", "Tarih", ""].map((h) => (
                    <th key={h} className="pb-2 text-left font-medium">{h}</th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/50">
                {data.items.map((row) => (
                  <tr key={row.iban}>
                    <td className="py-2.5 font-mono text-slate-200">
                      <Link to={`/accounts/${row.iban}`} className="hover:text-brand">{row.iban}</Link>
                    </td>
                    <td className="py-2.5 text-slate-400">{row.list_name}</td>
                    <td className="py-2.5 text-slate-400">{row.reason ?? "—"}</td>
                    <td className="py-2.5 text-slate-500">{row.added_by ?? "—"}</td>
                    <td className="py-2.5 text-slate-500">
                      {new Date(row.created_at).toLocaleDateString("tr-TR")}
                    </td>
                    <td className="py-2.5 text-right">
                      <Button
                        size="sm"
                        variant="ghost"
                        onClick={() => remove.mutate(row.iban)}
                        disabled={remove.isPending}
                        aria-label={`${row.iban} listeden çıkar`}
                      >
                        <Trash2 size={14} />
                      </Button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
