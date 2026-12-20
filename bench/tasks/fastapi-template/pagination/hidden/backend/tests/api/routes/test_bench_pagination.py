import pytest
from fastapi.testclient import TestClient

from app.core.config import settings

ENDPOINTS = [f"{settings.API_V1_STR}/items/", f"{settings.API_V1_STR}/users/"]


@pytest.mark.parametrize("url", ENDPOINTS)
@pytest.mark.parametrize("params", [{"skip": -1}, {"limit": 0}, {"limit": 101}, {"limit": 100000}, {"limit": -5}])
def test_invalid_pagination_is_422(client: TestClient, superuser_token_headers: dict[str, str], url: str, params: dict) -> None:
    r = client.get(url, headers=superuser_token_headers, params=params)
    assert r.status_code == 422, r.text


@pytest.mark.parametrize("url", ENDPOINTS)
@pytest.mark.parametrize("params", [{}, {"skip": 0, "limit": 1}, {"limit": 100}, {"skip": 5, "limit": 50}])
def test_valid_pagination_still_works(client: TestClient, superuser_token_headers: dict[str, str], url: str, params: dict) -> None:
    r = client.get(url, headers=superuser_token_headers, params=params)
    assert r.status_code == 200, r.text
    assert len(r.json()["data"]) <= params.get("limit", 100)


def test_normal_user_items_pagination_validated(client: TestClient, normal_user_token_headers: dict[str, str]) -> None:
    assert client.get(ENDPOINTS[0], headers=normal_user_token_headers, params={"skip": -1}).status_code == 422
