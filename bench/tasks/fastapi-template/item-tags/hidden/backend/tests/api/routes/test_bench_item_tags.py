import uuid

from fastapi.testclient import TestClient

from app.core.config import settings

URL = f"{settings.API_V1_STR}/items/"


def _tag() -> str:
    return f"t{uuid.uuid4().hex[:12]}"


def _create(client: TestClient, headers: dict[str, str], **extra: object) -> dict:
    r = client.post(URL, headers=headers, json={"title": "Foo", **extra})
    assert r.status_code == 200, r.text
    return r.json()


def test_create_without_tags_returns_empty_list(client: TestClient, normal_user_token_headers: dict[str, str]) -> None:
    assert _create(client, normal_user_token_headers)["tags"] == []


def test_tags_are_normalised_deduplicated_and_sorted(client: TestClient, normal_user_token_headers: dict[str, str]) -> None:
    item = _create(client, normal_user_token_headers, tags=["  Zeta ", "alpha", "ALPHA", "Beta"])
    assert item["tags"] == ["alpha", "beta", "zeta"]
    r = client.get(f"{URL}{item['id']}", headers=normal_user_token_headers)
    assert r.json()["tags"] == ["alpha", "beta", "zeta"]


def test_tag_validation(client: TestClient, normal_user_token_headers: dict[str, str]) -> None:
    for bad in (["x" * 31], ["   "], [f"t{i}" for i in range(11)]):
        r = client.post(URL, headers=normal_user_token_headers, json={"title": "Foo", "tags": bad})
        assert r.status_code == 422, (bad, r.text)
    assert _create(client, normal_user_token_headers, tags=[f"t{i}" for i in range(10)])["tags"]


def test_update_replaces_or_keeps_tags(client: TestClient, normal_user_token_headers: dict[str, str]) -> None:
    item = _create(client, normal_user_token_headers, tags=["one", "two"])
    r = client.put(f"{URL}{item['id']}", headers=normal_user_token_headers, json={"title": "Bar"})
    assert r.status_code == 200 and r.json()["tags"] == ["one", "two"]
    r = client.put(f"{URL}{item['id']}", headers=normal_user_token_headers, json={"tags": ["Three"]})
    assert r.status_code == 200 and r.json()["tags"] == ["three"]
    r = client.put(f"{URL}{item['id']}", headers=normal_user_token_headers, json={"tags": []})
    assert r.status_code == 200 and r.json()["tags"] == []


def test_filter_by_tag(client: TestClient, normal_user_token_headers: dict[str, str], superuser_token_headers: dict[str, str]) -> None:
    tag = _tag()
    mine = [_create(client, normal_user_token_headers, tags=[tag, "x"]) for _ in range(2)]
    _create(client, normal_user_token_headers, tags=["other"])
    theirs = _create(client, superuser_token_headers, tags=[tag])
    r = client.get(URL, headers=normal_user_token_headers, params={"tag": tag.upper()})
    assert r.status_code == 200
    body = r.json()
    assert body["count"] == 2
    assert sorted(i["id"] for i in body["data"]) == sorted(i["id"] for i in mine)
    r = client.get(URL, headers=superuser_token_headers, params={"tag": tag})
    assert r.json()["count"] == 3
    assert theirs["id"] in {i["id"] for i in r.json()["data"]}


def test_list_without_filter_includes_tags(client: TestClient, normal_user_token_headers: dict[str, str]) -> None:
    _create(client, normal_user_token_headers, tags=["listed"])
    r = client.get(URL, headers=normal_user_token_headers)
    assert all("tags" in i for i in r.json()["data"])
