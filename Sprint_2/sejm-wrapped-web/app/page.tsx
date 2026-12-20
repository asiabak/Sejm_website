import Link from "next/link";

export default function HomePage() {
  return (
    <main className="mx-auto flex min-h-[70vh] max-w-[1320px] flex-col items-center justify-center gap-6 px-6 text-center">
      <h1 className="text-3xl font-extrabold tracking-tight sm:text-4xl">
        Tu będzie strona główna
      </h1>
      <div className="flex flex-wrap items-center justify-center gap-4">
        <Link href="/analizy-wyborcze" className="btn btn-primary">
          Analizy wyborcze
        </Link>
        <Link href="/sejm-wrapped" className="btn">
          Sejm Wrapped
        </Link>
      </div>
    </main>
  );
}