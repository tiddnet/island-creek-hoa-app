#!/usr/bin/env python3
"""
One-time (or re-run-on-change) seed of the `roster` Firestore collection
from a local, private JSON file -- keeps real owner names/addresses out of
this public repo entirely.

firestore.rules let no browser write the roster, so this script logs in as
you: it sends a Google access token for an account that is Owner or Editor
of the Firebase project. Requests made with Google credentials skip the
security rules. By default it asks the gcloud CLI for the token
(`gcloud auth login` once, with that account); or pass --access-token.

Usage:
    python3 scripts/seed_roster.py --project-id island-creek-hoa \
        --source ~/git/island-creek-hoa/data/directory.json --verified-on 2026-12-01
"""
from __future__ import annotations

import argparse
import json
import re
import subprocess
import urllib.error
import urllib.request
from pathlib import Path


def slugify(address: str) -> str:
    return re.sub(r"[^a-z0-9]+", "-", address.lower()).strip("-")


def to_firestore_fields(doc: dict) -> dict:
    fields = {}
    for k, v in doc.items():
        if v is None:
            fields[k] = {"nullValue": None}
        elif isinstance(v, bool):
            fields[k] = {"booleanValue": v}
        elif isinstance(v, int):
            fields[k] = {"integerValue": str(v)}
        else:
            fields[k] = {"stringValue": str(v)}
    return {"fields": fields}


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--project-id", required=True)
    ap.add_argument(
        "--source",
        default=str(Path.home() / "git" / "island-creek-hoa" / "data" / "directory.json"),
        help="Local (private, never committed here) directory.json from the "
             "island-creek-hoa repo.",
    )
    ap.add_argument(
        "--verified-on",
        required=True,
        help="Date (YYYY-MM-DD) the lot list was verified against Dare County "
             "public records. Shown on the roll call.",
    )
    ap.add_argument(
        "--access-token",
        help="Google OAuth access token for a project Owner/Editor. Defaults to "
             "the output of `gcloud auth print-access-token`.",
    )
    args = ap.parse_args()
    if not re.fullmatch(r"\d{4}-\d{2}-\d{2}", args.verified_on):
        ap.error("--verified-on must be YYYY-MM-DD")

    data = json.loads(Path(args.source).expanduser().read_text())
    parcels = [p for p in data["parcels"] if not p["is_hoa_common"]]
    parcels.sort(key=lambda p: -p["lat"])  # north -> south, same as directory

    token = args.access_token
    if not token:
        try:
            token = subprocess.run(
                ["gcloud", "auth", "print-access-token"],
                check=True, capture_output=True, text=True,
            ).stdout.strip()
        except (OSError, subprocess.CalledProcessError) as e:
            ap.error(f"Couldn't get a Google access token from gcloud ({e}). "
                     "Run `gcloud auth login`, or pass --access-token.")

    base_url = f"https://firestore.googleapis.com/v1/projects/{args.project_id}/databases/(default)/documents/roster"

    for order, p in enumerate(parcels):
        address = p["address"].title()
        owner = " & ".join(x.title() for x in [p["owner1"], p["owner2"]] if x)
        listing = p.get("listing")
        house = listing["property_name"] if listing else None

        doc_id = slugify(address)
        body = to_firestore_fields({
            "address": address,
            "owner": owner,
            "house": house,
            "order": order,
            "verifiedOn": args.verified_on,
        })
        req = urllib.request.Request(
            f"{base_url}/{doc_id}",
            data=json.dumps(body).encode(),
            method="PATCH",
            headers={
                "Content-Type": "application/json",
                "Authorization": f"Bearer {token}",
                "X-Goog-User-Project": args.project_id,
            },
        )
        try:
            with urllib.request.urlopen(req) as resp:
                resp.read()
            print(f"  [{order:2d}] {address:26s} -> roster/{doc_id}")
        except urllib.error.HTTPError as e:
            print(f"  FAILED {address}: {e.code} {e.read().decode()}")
            raise

    print(f"\nSeeded {len(parcels)} roster documents to project {args.project_id}.")


if __name__ == "__main__":
    main()
