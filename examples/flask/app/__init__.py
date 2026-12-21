from flask import Flask

from .users import bp as users_bp

app = Flask(__name__)
app.register_blueprint(users_bp, url_prefix="/api/users")


@app.route("/health")
def health():
    return {"ok": True}
