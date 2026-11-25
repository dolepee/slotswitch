from datetime import datetime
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
KEY = os.environ.get("SLOTSWITCH_GNOKEY", "gnokey")
NODE = os.environ.get("SLOTSWITCH_GNODEV", "gnodev")
ROOT = Path(os.environ.get("GNOROOT", "")).resolve()
REALM = re.search(r'module\s*=\s*"([^"]+)"', (APP / "realm" / "gnomod.toml").read_text())[1]
ACTORS = ("desk-a", "desk-b", "team-a", "team-b", "team-c", "team-d")
ADDRESS = re.compile(r"\bg1[0-9a-z]{38}\b")


def run():
    if not (ROOT / "gnovm" / "stdlibs").is_dir():
        raise RuntimeError("Set GNOROOT to the pinned Gno source tree.")
    with tempfile.TemporaryDirectory(prefix="slotswitch-sdk-") as tmp:
        path = Path(tmp)
        password = secrets.token_urlsafe(24)
        env = dict(os.environ, GNOROOT=str(ROOT), GNOHOME=str(path))
        addresses = {}
        attempts = []

        def key(*args, password_lines=0):
            return subprocess.run(
                [str(KEY), *map(str, args)], input=(password + "\n") * password_lines,
                text=True, capture_output=True, env=env, timeout=20,
            )

        for actor in ACTORS:
            result = key("add", "-nobackup", "-insecure-password-stdin", "-home", path, actor, password_lines=2)
            if result.returncode:
                raise RuntimeError("could not create disposable local key " + actor)
        result = key("list", "-home", path)
        for line in result.stdout.splitlines():
            match = ADDRESS.search(line)
            if match:
                for actor in ACTORS:
                    if actor in line:
                        addresses[actor] = match.group()
        assert len(addresses) == len(ACTORS), "missing public test address"
        with socket.socket() as allocation:
            allocation.bind(("127.0.0.1", 0))
            port = allocation.getsockname()[1]
        listener = f"127.0.0.1:{port}"
        remote = f"http://{listener}"
        command = [
            str(NODE), "local", "-root", str(ROOT), "-home", str(path),
            "-chain-id", "slotswitch-core-local", "-node-rpc-listener", listener,
            "-no-web", "-no-watch", "-unsafe-api=false", "-no-examples",
            "-empty-blocks",
        ]
        for addr in addresses.values():
            command.extend(["-add-account", addr + "=10000000000ugnot"])
        command.append(str(APP / "realm"))
        with (path / "node.log").open("w") as log:
            node = subprocess.Popen(command, cwd=APP / "realm", stdout=log, stderr=log, env=env)
            try:
                for _ in range(70):
                    if node.poll() is not None:
                        raise RuntimeError("local node start failed")
                    try:
                        with urlopen(remote + "/status", timeout=1) as request:
                            status = json.load(request)
                        result = status["result"]
                        if result["node_info"]["network"] == "slotswitch-core-local":
                            break
                    except (OSError, KeyError):
                        time.sleep(0.12)
                else:
                    raise RuntimeError("local node did not start")

                def tx(actor, function, *args, refused=None, attached=None):
                    argv = [
                        "maketx", "call", "-home", path, "-remote", remote,
                        "-chainid", "slotswitch-core-local", "-pkgpath", REALM, "-func", function,
                        "-insecure-password-stdin", "-gas-fee", "50000ugnot",
                        "-gas-wanted", "20000000", "-simulate", "skip" if refused else "test",
                    ]
                    for arg in args:
                        argv.extend(("-args", arg))
                    if attached:
                        argv.extend(("-send", attached))
                    result = key(*argv, actor, password_lines=1)
                    output = result.stdout + result.stderr
                    # The dev proxy can switch from its boot node while the
                    # CLI prepares the first signature. Retry only a CheckTx
                    # refusal, before any message could execute.
                    if not attempts and "check transaction failed" in output and "signature verification failed" in output:
                        result = key(*argv, actor, password_lines=1)
                        output = result.stdout + result.stderr
                    accepted = "OK!" in output and result.returncode == 0
                    attempts.append({
                        "actor": actor, "function": function, "arguments": args,
                        "accepted": accepted, "expected_refusal": refused, "output": output,
                    })
                    if refused is None:
                        assert accepted, f"{function} failed: {output}"
                    else:
                        assert not accepted and refused in output, f"{function} wrong refusal: {output}"

                def roster():
                    result = []
                    for slot_id in range(1, 5):
                        response = key(
                            "query", "-remote", remote, "-home", path, "-data",
                            REALM + f".Reservation(1,{slot_id})", "vm/qeval",
                        )
                        assert response.returncode == 0, response.stdout + response.stderr
                        record = re.search(r'(g1[0-9a-z]{38}),(g1[0-9a-z]{38}),(\d+),(true|false)', response.stdout)
                        assert record, response.stdout + response.stderr
                        result.append(record.groups())
                    return result


                def view(expression):
                    result = key(
                        "query", "-remote", remote, "-home", path, "-data",
                        REALM + "." + expression, "vm/qeval",
                    )
                    assert result.returncode == 0, result.stdout + result.stderr
                    return result.stdout

                def json_view(expression):
                    result = key(
                        "query", "-remote", remote, "-home", path, "-data",
                        REALM + "." + expression, "vm/qeval_json",
                    )
                    assert result.returncode == 0, result.stdout + result.stderr
                    return json.loads(result.stdout.split("data:", 1)[1].strip())

                def committed_time():
                    with urlopen(remote + "/status", timeout=4) as response:
                        stamp = json.load(response)["result"]["sync_info"]["latest_block_time"]
                    return datetime.fromisoformat(stamp).timestamp()

                start = int(time.time()) + 3600
                cutoff = start - 60
                tx("desk-a", "Create", addresses["desk-b"], start, start + 4 * 900, cutoff)
                assert "(false bool)" in view("Accepted(1)")
                assert "Clinic awaiting acceptance" in view('Render("1")')
                tx("desk-a", "Issue", 1, start, addresses["team-a"], refused="second issuer has not accepted")
                tx("team-a", "Accept", 1, 1, refused="invited issuer required")
                tx("desk-b", "Accept", 1, 1, refused="fewer than two teams")
                tx("desk-b", "Enroll", 1, addresses["team-a"], "Team A", refused="first issuer")
                for actor, alias in zip(ACTORS[2:], ("Team A", "Team B", "Team C", "Team D")):
                    tx("desk-a", "Enroll", 1, addresses[actor], alias)
                assert "Draft revision 5" in view('Render("1")')
                tx("desk-a", "Enroll", 1, addresses["desk-b"], "team a", refused="alias already in use")
                tx("desk-b", "Accept", 1, 4, refused="clinic draft changed since preview")
                tx("desk-b", "Accept", 1, 5, attached="1ugnot", refused="direct wallet call with no attached funds")
                tx("desk-b", "Accept", 1, 5)
                assert "(true bool)" in view("Accepted(1)")
                tx("desk-a", "Enroll", 1, addresses["desk-b"], "Team E", refused="open draft")
                tx("desk-a", "Issue", 1, start - 1, addresses["team-a"], refused="invalid slot")
                for index, actor in enumerate(ACTORS[2:]):
                    tx(ACTORS[index % 2], "Issue", 1, start + index * 900, addresses[actor])
                before = roster()
                before_view = view("Roster(1)")
                tx("team-a", "Propose", 1, 1, 2, 3, 1, 1, 1, cutoff + 1, refused="invalid expiry")
                tx("team-a", "Propose", 1, 1, 2, 3, 2, 1, 1, cutoff, refused="slot changed since preview")
                tx("team-a", "Propose", 1, 1, 2, 3, 1, 1, 1, cutoff)
                tx("team-a", "Propose", 1, 1, 3, 0, 1, 1, 0, cutoff, refused="open proposal")
                tx("team-c", "Propose", 1, 3, 1, 0, 1, 1, 0, cutoff)
                tx("team-d", "Approve", 1, 1, "true", refused="holder required")
                for actor in ACTORS[2:5]:
                    tx(actor, "Approve", 1, 1, "true")
                approved_preview = view('Render("1/proposal/1")')
                assert all(addresses[actor] in approved_preview for actor in ACTORS[2:5])
                assert approved_preview.count("Approved |") == 3
                for actor in ("team-a", "team-c"):
                    tx(actor, "Approve", 1, 2, "true")
                tx("team-b", "Approve", 1, 1, "false")
                assert view('Render("1/proposal/1")').count("Approved |") == 2
                tx("team-a", "Settle", 1, 1, refused="all holders must approve")
                assert roster() == before and view("Roster(1)") == before_view
                tx("team-b", "Approve", 1, 1, "true")
                tx("team-d", "Settle", 1, 1, refused="holder required")
                tx("team-a", "Settle", 1, 1)
                after = roster()
                after_view = view("Roster(1)")
                after_render = view('Render("1")')
                assert all(addresses[actor] in after_render for actor in ACTORS)
                receipt = view("Receipt(1,1)")
                rendered_receipt = view('Render("1/receipt/1")')
                assert "Exchange confirmed" in rendered_receipt and "Team A | Team C" in rendered_receipt
                assert all(addresses[a] in receipt for a in ("team-a", "team-b", "team-c"))
                assert addresses["team-d"] not in receipt
                assert [row[1] for row in after] == [addresses[a] for a in ("team-c", "team-a", "team-b", "team-d")]
                assert [row[0] for row in after] == [row[0] for row in before]
                assert [row[2] for row in after] == ["2", "2", "2", "1"]
                assert after[3] == before[3]
                tx("team-c", "Settle", 1, 2, refused="proposal is stale")
                tx("team-a", "Settle", 1, 1, refused="proposal is settled")
                assert roster() == after and view("Roster(1)") == after_view
                assert view('Render("1")') == after_render
                tx("team-c", "Propose", 1, 1, 2, 3, 2, 2, 2, cutoff)
                assert '"closed"' in view("ProposalState(1,2)")
                for actor in ACTORS[2:5]:
                    tx(actor, "Approve", 1, 3, "true")
                tx("desk-a", "CancelSlot", 1, 2, refused="active slot issuer required")
                tx("desk-b", "CancelSlot", 1, 2)
                cancelled = roster()
                assert cancelled[0] == after[0] and cancelled[2:] == after[2:]
                assert cancelled[1][:2] == after[1][:2] and cancelled[1][2:] == ("3", "false")
                tx("team-a", "Settle", 1, 3, refused="proposal is stale")
                assert roster() == cancelled and view("Receipt(1,1)") == receipt
                assert view('Render("1/receipt/1")') == rendered_receipt
                tx("team-c", "Withdraw", 1, 3)
                assert '"closed"' in view("ProposalState(1,3)")
                tx("team-c", "Propose", 1, 1, 3, 0, 2, 2, 0, cutoff)
                assert '"open"' in view("ProposalState(1,4)")
                pair_preview = view('Render("1/proposal/4")')
                assert addresses["team-c"] + " | #1 | #3 | Pending" in pair_preview
                assert addresses["team-b"] + " | #3 | #1 | Pending" in pair_preview
                pair_actions_start = len(attempts)
                tx("team-c", "Approve", 1, 4, "true")
                tx("team-c", "Settle", 1, 4, refused="all holders must approve")
                assert roster() == cancelled
                tx("team-b", "Approve", 1, 4, "true")
                tx("team-b", "Settle", 1, 4)
                pair_roster = roster()
                assert pair_roster[0] == (after[0][0], addresses["team-b"], "3", "true")
                assert pair_roster[2] == (after[2][0], addresses["team-c"], "3", "true")
                assert pair_roster[1] == cancelled[1] and pair_roster[3] == cancelled[3]
                pair_receipt = view("Receipt(1,4)")
                assert addresses["team-c"] in pair_receipt and addresses["team-b"] in pair_receipt
                assert addresses["team-d"] not in pair_receipt and view("Receipt(1,1)") == receipt
                pair_actions = attempts[pair_actions_start:]

                expiry = int(committed_time()) + 15
                tx("team-b", "Propose", 1, 1, 3, 0, 3, 3, 0, expiry)
                tx("team-b", "Approve", 1, 5, "true")
                tx("team-c", "Approve", 1, 5, "true")
                assert '"open"' in view("ProposalState(1,5)")
                for _ in range(8):
                    if committed_time() >= expiry:
                        break
                    time.sleep(2)
                    # A fresh block also advances the dev node when it has no
                    # scheduled activity. This acceptance is idempotent.
                    tx("desk-b", "Accept", 1, 5)
                assert committed_time() >= expiry, "development node did not advance to the expiry"
                tx("team-b", "Settle", 1, 5, refused="proposal is expired")
                assert roster() == pair_roster
                refused_height = re.search(r"HEIGHT:\s*(\d+)", attempts[-1]["output"])
                assert refused_height and int(refused_height[1]) > 0
                with urlopen(remote + "/block?height=" + refused_height[1], timeout=4) as response:
                    block_time = json.load(response)["result"]["block"]["header"]["time"]
                assert datetime.fromisoformat(block_time).timestamp() >= expiry
                api_examples = {call: json_view(call) for call in (
                    "Clinic(1)", "Roster(1)", "Proposal(1,1)", "Receipt(1,1)", "Proposal(1,5)",
                )}
                report = {
                    "network": "slotswitch-core-local", "realm": REALM,
                    "actors": addresses, "before": before,
                    "after": after, "receipt": receipt, "after_issuer_cancellation": cancelled,
                    "pair": {
                        "proposal": 4, "before": cancelled, "after": pair_roster, "receipt": pair_receipt,
                        "transactions": pair_actions,
                    },
                    "expiry": {
                        "proposal": 5, "expires_at": expiry, "refusal_height": int(refused_height[1]),
                        "refusal_block_time": block_time,
                    },
                    "transactions": attempts,
                }
                evidence = Path(os.environ.get("SLOTSWITCH_REPORT_DIR", str(APP / ".artifacts")))
                evidence.mkdir(parents=True, exist_ok=True)
                (evidence / "sdk-results.json").write_text(json.dumps(report, indent=2) + "\n")
                (evidence / "read-api-fixture.json").write_text(json.dumps(api_examples, indent=2) + "\n")
                print(f"{len(attempts)} signed calls, {sum(x['accepted'] for x in attempts)} accepted.")
                print("Two-desk acceptance, pair and triple swaps, stale and timed refusals, and receipts passed.")
            except (AssertionError, RuntimeError):
                lines = (path / "node.log").read_text().splitlines()
                print("\n".join(line for line in lines if "mnemonic" not in line.lower())[-2800:])
                raise
            finally:
                node.terminate()
                try:
                    node.wait(timeout=4)
                except subprocess.TimeoutExpired:
                    node.kill()
                    node.wait(timeout=4)


if __name__ == "__main__":
    run()
