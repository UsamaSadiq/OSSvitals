from datetime import date

import pandas as pd

from collectors.health.snapshot import RETIRED_COLUMNS, merged_history
from dashboard.lib.scoring import _score_readme_quality

README = {"readme.getting-help": "True", "readme.security": "False", "readme.good_links": "[]", "readme.bad_links": "[]"}


def test_retired_columns_leave_the_carried_over_history():
    yesterday = pd.DataFrame([{"repo_name": "o/r", "TIMESTAMP": "2026-12-03", **README, **dict.fromkeys(RETIRED_COLUMNS, "True")}])
    today = pd.DataFrame([{"repo_name": "o/r", "TIMESTAMP": "2026-12-04", **README}])
    history = merged_history(yesterday, today, date(2026, 12, 4), history_days=30)
    assert not set(RETIRED_COLUMNS) & set(history.columns)
    scores = [_score_readme_quality(row) for _, row in history.iterrows()]
    assert scores[0] == scores[1]
