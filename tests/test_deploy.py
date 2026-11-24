"""Exercise production deploy decisions with real Git history and fake Docker/HTTP.

No production host, SSH connection, containers, or network calls are used.
"""
import json
import os
from pathlib import Path
import shutil
import subprocess
import sys

import pytest

ROOT = Path(__file__).resolve().parents[1]


def run(*args, cwd, env=None):
    return subprocess.run(args, cwd=cwd, env=env, text=True, capture_output=True)


def git(repo, *args):
    result = run("git", *args, cwd=repo)
    assert result.returncode == 0, result.stderr
    return result.stdout.strip()


@pytest.fixture
def deployment(tmp_path):
    remote = tmp_path / "remote.git"
    source = tmp_path / "source"
    host = tmp_path / "host"
    fake_bin = tmp_path / "bin"
    fake_bin.mkdir()
    source.mkdir()
    git(tmp_path, "init", "--bare", str(remote))
    git(source, "init", "-b", "main")
    git(source, "config", "user.email", "test@example.com")
    git(source, "config", "user.name", "Deploy Test")
    (source / "deploy").mkdir()
    shutil.copy(ROOT / "deploy/deploy.sh", source / "deploy/deploy.sh")
    (source / "version").write_text("initial")
    git(source, "add", ".")
    git(source, "commit", "-m", "Initial")
    git(source, "remote", "add", "origin", str(remote))
    git(source, "push", "-u", "origin", "main")
    git(remote, "symbolic-ref", "HEAD", "refs/heads/main")
    git(tmp_path, "clone", str(remote), str(host))

    # Record calls, optionally fail, and never invoke the real commands.
    stub = "#!" + sys.executable + "\n" + '''
import json, os, pathlib, sys
name = pathlib.Path(sys.argv[0]).name
with open(os.environ["DEPLOY_TEST_LOG"], "a") as log:
    log.write(json.dumps([name, *sys.argv[1:]]) + "\\n")
if name == os.environ.get("DEPLOY_TEST_FAIL"):
    sys.exit(1)
'''
    for command in ("docker", "curl", "ssh"):
        path = fake_bin / command
        path.write_text(stub)
        path.chmod(0o755)
    env = {**os.environ, "PATH": str(fake_bin) + os.pathsep + os.environ["PATH"],
           "DEPLOY_TEST_LOG": str(tmp_path / "calls.jsonl")}
    return source, host, env


def advance(source, text):
    (source / "version").write_text(text)
    git(source, "add", "version")
    git(source, "commit", "-m", text)
    return git(source, "rev-parse", "HEAD")


def calls(env):
    path = Path(env["DEPLOY_TEST_LOG"])
    return [json.loads(line) for line in path.read_text().splitlines()] if path.exists() else []


def deploy(host, env, *args):
    return run("bash", "deploy/deploy.sh", *args, cwd=host, env=env)


def test_deploy_uses_checked_commit_even_when_main_has_advanced(deployment):
    source, host, env = deployment
    checked = advance(source, "checked")
    advance(source, "not checked yet")
    git(source, "push")
    result = deploy(host, env, checked)
    assert result.returncode == 0, result.stderr
    assert git(host, "rev-parse", "HEAD") == checked
    assert (host / "version").read_text() == "checked"
    assert calls(env)[0] == ["docker", "compose", "up", "-d", "--build"]
    health = calls(env)[-1]
    assert health[0] == "curl"
    assert "course-advising-chatbot.us.reclaim.cloud:443:127.0.0.1" in health
    assert health[-1] == "https://course-advising-chatbot.us.reclaim.cloud/api/health"


def test_manual_deploy_updates_to_latest_main(deployment):
    source, host, env = deployment
    latest = advance(source, "latest")
    git(source, "push")
    assert deploy(host, env).returncode == 0
    assert git(host, "rev-parse", "HEAD") == latest


@pytest.mark.parametrize("state", ["dirty", "wrong branch", "not on main", "rollback", "invalid sha"])
def test_rejects_unsafe_checkout_before_touching_containers(deployment, state):
    source, host, env = deployment
    target = git(source, "rev-parse", "HEAD")
    if state == "dirty":
        (host / "version").write_text("local changes")
    elif state == "wrong branch":
        git(host, "checkout", "-b", "feature")
    elif state == "not on main":
        git(source, "checkout", "-b", "feature")
        target = advance(source, "feature only")
        git(source, "push", "origin", "feature")
        git(host, "fetch", "origin", "feature")
    elif state == "rollback":
        advance(source, "already deployed")
        git(source, "push")
        git(host, "pull", "--ff-only")
    else:
        target = "main; echo unexpected"
    result = deploy(host, env, target)
    assert result.returncode != 0
    assert calls(env) == []


@pytest.mark.parametrize("failure", ["docker", "curl"])
def test_build_or_health_failure_is_not_reported_as_success(deployment, failure):
    _, host, env = deployment
    result = deploy(host, {**env, "DEPLOY_TEST_FAIL": failure})
    assert result.returncode != 0
    assert "Deployment completed." not in result.stdout
    if failure == "docker":
        assert not any(call[0] == "curl" for call in calls(env))


def test_runner_refuses_missing_configuration_without_connecting(deployment):
    _, host, env = deployment
    env = {key: value for key, value in env.items() if not key.startswith("RECLAIM_")}
    result = run("bash", str(ROOT / "deploy/reclaim-ssh.sh"), cwd=host, env=env)
    assert result.returncode != 0
    assert "Set RECLAIM_HOST" in result.stderr
    assert calls(env) == []
