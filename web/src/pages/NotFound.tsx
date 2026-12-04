import { Link } from "react-router";
import { usePageTitle } from "../layout/pageTitle";
import { useSiteMeta } from "../layout/siteMeta";

export function NotFound() {
  usePageTitle("Page not found");
  const { artwork, voice } = useSiteMeta();
  const themed = Boolean(artwork && voice.notFoundTitle);

  return (
    <section className={themed ? "page not-found not-found--art" : "page"} aria-labelledby="page-title">
      {themed && artwork && <img className="not-found__art" src={artwork.src} alt="" width={160} height={160} />}
      <div>
        <h1 id="page-title">{voice.notFoundTitle ?? "Page not found"}</h1>
        <p>{voice.notFoundBody ?? "There is no page at this address."}</p>
        <p>
          <Link to="/">Go to the home page</Link>
        </p>
      </div>
    </section>
  );
}
