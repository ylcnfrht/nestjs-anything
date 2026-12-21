from flask import Blueprint, jsonify, abort

bp = Blueprint("users", __name__, url_prefix="/ignored-when-registered-with-prefix")
USERS = {1: {"id": 1, "name": "Ada"}}


@bp.route("/<int:user_id>", methods=["GET", "DELETE"])
def user(user_id):
    if user_id not in USERS:
        abort(404)
    return jsonify(USERS[user_id])


@bp.post("/")
def create():
    return {}, 201
