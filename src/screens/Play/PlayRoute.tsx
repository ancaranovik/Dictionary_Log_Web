import { Link, useLocation, useParams } from "react-router";
import { useTranslation } from "react-i18next";
import { decodeConfig } from "../../games/session";
import { ChoiceGame } from "../../games/choice/ChoiceGame";
import { FlashcardsGame } from "../../games/flashcards/FlashcardsGame";
import { MatchingGame } from "../../games/matching/MatchingGame";

/** Decodes and validates the session config from the URL, then hands it to the game. */
export function PlayRoute() {
  const { t } = useTranslation();
  const { game } = useParams();
  const location = useLocation();
  const cfg = decodeConfig(new URLSearchParams(location.search).get("cfg") ?? "");
  if (!cfg || cfg.game !== game) {
    return (
      <main className="fatal">
        <div>
          <h1>{t("practice.badConfig")}</h1>
          <p>
            <Link className="btn" to="/practice">
              {t("practice.title")}
            </Link>
          </p>
        </div>
      </main>
    );
  }
  switch (cfg.game) {
    case "choice":
      return <ChoiceGame cfg={cfg} />;
    case "flashcards":
      return <FlashcardsGame cfg={cfg} />;
    case "matching":
      return <MatchingGame cfg={cfg} />;
    default:
      return (
        <main className="fatal">
          <h1>{t(`practice.games.${cfg.game}`)}</h1>
        </main>
      );
  }
}
