"""Reproduce the current V4 recovery lifecycle on a disposable loopback chain.

Requires the pinned Gno source tree in GNOROOT and gnokey/gnodev on PATH (or
SLOTSWITCH_GNOKEY and SLOTSWITCH_GNODEV). No public RPC, existing wallet or
credentials are used. Reports contain public test addresses and transaction
evidence only; the temporary signing keys are deleted when the run finishes.
"""

import base64
from datetime import datetime, timezone
import hashlib
import json
import os
from pathlib import Path
import re
import secrets
import socket
import subprocess
import tempfile
import time
from urllib.request import urlopen


APP = Path(__file__).resolve().parents[1]
REALM_DIR = APP / "realm-v4"
REALM = re.search(r'module\s*=\s*"([^"]+)"', (REALM_DIR / "gnomod.toml").read_text())[1]
ROOT = Path(os.environ.get("GNOROOT", "")).resolve()
KEY = os.environ.get("SLOTSWITCH_GNOKEY", "gnokey")
NODE = os.environ.get("SLOTSWITCH_GNODEV", "gnodev")
NETWORK = "slotswitch-v4-local"
TEAMS = tuple("team-" + letter for letter in "abcdefghijkl")
ACTORS = ("desk-a", "desk-b", *TEAMS)
ADDRESS = re.compile(r"\bg1[0-9a-z]{38}\b")


def decode_value(typed):
    """Decode the primitive/struct/slice values used by V4's read API."""
    if "N" in typed:
        return int.from_bytes(base64.b64decode(typed["N"]), "little", signed=True)
    value = typed.get("V")
    if value is None:
        kind = typed.get("T", {}).get("@type")
        if kind == "/gno.PrimitiveType":
            return "" if typed["T"].get("value") == "16" else 0
        if kind == "/gno.SliceType":
            return []
        return None
    kind = value.get("@type")
    if kind == "/gno.StringValue":
        return value["value"]
    if kind == "/gno.StructValue":
        return [decode_value(field) for field in value["Fields"]]
    if kind == "/gno.ArrayValue":
        return [decode_value(item) for item in value.get("List", [])]
    if kind == "/gno.SliceValue":
        offset = int(value.get("Offset", 0))
        length = int(value["Length"])
        items = value["Base"].get("List", [])
        return [decode_value(item) for item in items[offset:offset + length]]
    raise AssertionError("Unexpected Gno JSON value: " + str(kind))


def reservation(fields):
    names = ("id", "issuer", "holder", "alias", "start", "revision", "active")
    assert len(fields) == len(names), "V4 reservation schema changed"
    result = dict(zip(names, fields))
    result["active"] = bool(result["active"])
    return result


def run():
    if not (ROOT / "gnovm" / "stdlibs").is_dir():
        raise RuntimeError("Set GNOROOT to the pinned Gno source tree.")
    with tempfile.TemporaryDirectory(prefix="slotswitch-v4-sdk-") as temporary:
        key_home = Path(temporary)
        password = secrets.token_urlsafe(24)
        environment = dict(os.environ, GNOROOT=str(ROOT), GNOHOME=str(key_home))
        addresses = {}
        transactions = []

        def key(*arguments, password_lines=0):
            return subprocess.run(
                [str(KEY), *map(str, arguments)],
                input=(password + "\n") * password_lines,
                text=True, capture_output=True, env=environment, timeout=30,
            )

        for actor in ACTORS:
            result = key("add", "-nobackup", "-insecure-password-stdin", "-home", key_home,
                         actor, password_lines=2)
            if result.returncode:
                raise RuntimeError("Could not create disposable local key " + actor)
        result = key("list", "-home", key_home)
        for line in result.stdout.splitlines():
            address = ADDRESS.search(line)
            if address:
                for actor in ACTORS:
                    if actor in line:
                        addresses[actor] = address.group()
        assert len(addresses) == len(ACTORS), "Missing disposable public address"

        with socket.socket() as allocation:
            allocation.bind(("127.0.0.1", 0))
            listener = "127.0.0.1:" + str(allocation.getsockname()[1])
        remote = "http://" + listener
        command = [
            str(NODE), "local", "-root", str(ROOT), "-home", str(key_home),
            "-chain-id", NETWORK, "-node-rpc-listener", listener,
            "-no-web", "-no-watch", "-unsafe-api=false", "-no-examples", "-empty-blocks",
        ]
        for account in addresses.values():
            command.extend(("-add-account", account + "=10000000000ugnot"))
        command.append(str(REALM_DIR))

        with (key_home / "node.log").open("w") as log:
            node = subprocess.Popen(command, cwd=REALM_DIR, stdout=log, stderr=log, env=environment)
            try:
                for _ in range(100):
                    if node.poll() is not None:
                        raise RuntimeError("Disposable local node exited during startup.")
                    try:
                        with urlopen(remote + "/status", timeout=1) as response:
                            status = json.load(response)["result"]
                        if status["node_info"]["network"] == NETWORK:
                            break
                    except (OSError, KeyError):
                        time.sleep(0.1)
                else:
                    raise RuntimeError("Disposable local node did not become ready.")

                def tx(actor, function, *arguments):
                    arguments = tuple(map(str, arguments))
                    command = [
                        "maketx", "call", "-home", key_home, "-remote", remote,
                        "-chainid", NETWORK, "-pkgpath", REALM, "-func", function,
                        "-insecure-password-stdin", "-gas-fee", "50000ugnot",
                        "-gas-wanted", "20000000", "-simulate", "test",
                    ]
                    for argument in arguments:
                        command.extend(("-args", argument))
                    result = key(*command, actor, password_lines=1)
                    output = result.stdout + result.stderr
                    # gnodev can replace its boot node while the first CLI call
                    # prepares a signature. Only retry an explicit CheckTx
                    # signature refusal before a transaction could execute.
                    if not transactions and "check transaction failed" in output and "signature verification failed" in output:
                        result = key(*command, actor, password_lines=1)
                        output = result.stdout + result.stderr
                    accepted = result.returncode == 0 and "OK!" in output
                    assert accepted, function + " failed: " + output
                    height = re.search(r"HEIGHT:\s*(\d+)", output)
                    tx_hash = re.search(r"TX HASH:\s*(\S+)", output)
                    assert height and tx_hash, "Missing committed transaction evidence"
                    transactions.append({
                        "actor": actor, "function": function, "arguments": arguments,
                        "accepted": True, "height": int(height[1]), "hash": tx_hash[1],
                        "output": output,
                    })

                def query(expression):
                    response = key("query", "-remote", remote, "-home", key_home,
                                   "-data", REALM + "." + expression, "vm/qeval_json")
                    assert response.returncode == 0, response.stdout + response.stderr
                    payload = json.loads(response.stdout.split("data:", 1)[1].strip())
                    assert len(payload["results"]) == 1, "Unexpected query result count"
                    return decode_value(payload["results"][0])

                def roster():
                    return [reservation(item) for item in query("Roster(1)")]

                start = int(time.time()) + 3600
                cutoff = start - 60
                tx("desk-a", "Create", addresses["desk-b"], start, start + 12 * 900, cutoff)
                for actor in TEAMS:
                    tx("desk-a", "Enroll", 1, addresses[actor], "Team " + actor[-1].upper())
                draft = query("Clinic(1)")
                assert draft[2] == 0 and draft[3] == 13 and len(draft[7]) == 12, "Unexpected V4 draft readback"
                tx("desk-b", "Accept", 1, draft[3])
                assert query("Clinic(1)")[2] == 1
                for index, actor in enumerate(TEAMS):
                    tx(ACTORS[index % 2], "Issue", 1, start + index * 900, addresses[actor])
                before = roster()
                assert len(before) == 12
                assert [item["holder"] for item in before] == [addresses[actor] for actor in TEAMS]

                tx("team-a", "ProposeCycle", 1, 1, 2, 3, 4, 1, 1, 1, 1, cutoff)
                proposal = query("Proposal(1,1)")
                assert proposal[2] == "open" and len(proposal[4]) == 4
                assert [bool(move[3]) for move in proposal[4]] == [True, False, False, False]
                tx("team-b", "Approve", 1, 1, "true")
                tx("team-c", "Approve", 1, 1, "true")
                approved = query("Proposal(1,1)")
                assert [bool(move[3]) for move in approved[4]] == [True, True, True, False]
                assert roster() == before, "Approvals changed the roster before settlement"

                tx("team-d", "ApproveAndSettle", 1, 1)
                after = roster()
                expected_holders = [addresses[actor] for actor in ("team-d", "team-a", "team-b", "team-c")]
                assert [item["holder"] for item in after[:4]] == expected_holders
                assert [item["revision"] for item in after[:4]] == [2, 2, 2, 2]
                assert after[4:] == before[4:], "Uninvolved appointments changed"
                for old, new in zip(before, after):
                    assert (old["id"], old["issuer"], old["start"], old["active"]) == (
                        new["id"], new["issuer"], new["start"], new["active"])

                settled = query("Proposal(1,1)")
                assert settled[2] == "settled" and all(bool(move[3]) for move in settled[4])
                receipt = query("Receipt(1,1)")
                assert receipt[0:2] == [1, 1]
                assert receipt[2] == transactions[-1]["height"] and receipt[3] > 0
                assert [reservation(item) for item in receipt[4]] == before[:4]
                assert [reservation(item) for item in receipt[5]] == after[:4]
                rendered_receipt = query('Render("1/receipt/1")')
                assert "Exchange confirmed" in rendered_receipt
                assert "Team A | Team D" in rendered_receipt
                assert "Team E" not in rendered_receipt
                recovery = query("RecoverySchedule(1)")
                assert [reservation(item) for item in recovery[1]] == after
                desk_rosters = {
                    desk: [item for item in after if item["issuer"] == addresses[desk]]
                    for desk in ("desk-a", "desk-b")
                }
                assert all(len(rows) == 6 for rows in desk_rosters.values())

                report = {
                    "verified_at_utc": datetime.now(timezone.utc).isoformat(),
                    "scope": "Signed local V4 functional lifecycle using disposable keys; synthetic appointments; no public chain or independent users.",
                    "network": NETWORK, "realm": REALM,
                    "source_sha256": {p.name: hashlib.sha256(p.read_bytes()).hexdigest()
                                      for p in sorted(REALM_DIR.glob("*.gno")) if not p.name.endswith("_test.gno")},
                    "actors": addresses, "before": before, "after": after,
                    "unchanged_booking_ids": [item["id"] for item in after[4:]],
                    "desk_rosters": desk_rosters,
                    "receipt": {"clinic_id": receipt[0], "proposal_id": receipt[1],
                                "height": receipt[2], "time": receipt[3],
                                "before": [reservation(item) for item in receipt[4]],
                                "after": [reservation(item) for item in receipt[5]],
                                "rendered": rendered_receipt},
                    "transactions": transactions,
                    "passed": True,
                }
                destination = Path(os.environ.get("SLOTSWITCH_REPORT_DIR", str(APP / ".artifacts")))
                destination.mkdir(parents=True, exist_ok=True)
                report_file = destination / "sdk-v4-results.json"
                report_file.write_text(json.dumps(report, indent=2) + "\n")
                print(str(len(transactions)) + " signed V4 calls accepted on a disposable loopback chain.")
                print("Two desks, twelve bookings, four holder approvals, final ApproveAndSettle, eight unchanged bookings, and receipt verified.")
                print("Report: " + str(report_file))
            finally:
                node.terminate()
                try:
                    node.wait(timeout=4)
                except subprocess.TimeoutExpired:
                    node.kill()
                    node.wait(timeout=4)


if __name__ == "__main__":
    run()
