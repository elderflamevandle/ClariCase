import json
import logging
import sys

import pytest

from src.obs import logsetup


@pytest.fixture(autouse=True)
def reset_claricase_logger():
    logger = logging.getLogger(logsetup.LOGGER_NAME)
    old_handlers = list(logger.handlers)
    old_level = logger.level
    old_propagate = logger.propagate
    old_configured = logsetup._configured
    for handler in old_handlers:
        logger.removeHandler(handler)
    logsetup._configured = False
    yield
    for handler in list(logger.handlers):
        logger.removeHandler(handler)
        if handler not in old_handlers:
            handler.close()
    for handler in old_handlers:
        logger.addHandler(handler)
    logger.setLevel(old_level)
    logger.propagate = old_propagate
    logsetup._configured = old_configured


def test_default_mode_emits_json_to_stdout_without_creating_log_files(
    monkeypatch, tmp_path, capsys,
):
    monkeypatch.delenv(logsetup.ENV_LOG_MODE, raising=False)
    monkeypatch.setenv(logsetup.ENV_LOG_DIR, str(tmp_path))

    logsetup.configure()
    logsetup.get_logger("test").info(
        "safety_gate_blocked",
        extra={"step": "safety_gate", "categories": ["profanity"]},
    )

    line = capsys.readouterr().out.strip()
    event = json.loads(line)
    assert event["message"] == "safety_gate_blocked"
    assert event["step"] == "safety_gate"
    assert event["categories"] == ["profanity"]
    assert list(tmp_path.iterdir()) == []


def test_file_mode_writes_the_existing_json_log(tmp_path):
    logsetup.configure(mode="file", log_dir=tmp_path)
    logsetup.get_logger("test").info("local_file_event")

    lines = (tmp_path / logsetup.JSON_LOG_FILENAME).read_text(
        encoding="utf-8"
    ).splitlines()
    assert json.loads(lines[-1])["message"] == "local_file_event"


def test_exception_formatters_omit_exception_messages():
    private_text = "private complaint details"
    try:
        raise ValueError(private_text)
    except ValueError:
        record = logging.LogRecord(
            "test", logging.ERROR, __file__, 1, "prediction failed", (), None
        )
        record.correlation_id = ""
        record.exc_info = sys.exc_info()

    json_line = logsetup.JsonFormatter().format(record)
    text_line = logsetup._text_formatter().format(record)

    event = json.loads(json_line)
    assert event["exc_type"] == "ValueError"
    assert "exc_message" not in event
    assert private_text not in json_line
    assert private_text not in text_line
