from rest_framework.exceptions import APIException
from rest_framework.views import exception_handler as drf_exception_handler

class Conflict(APIException):
    status_code = 409
    default_detail = "This incident changed. Refresh it and try again."
    default_code = "conflict"

def exception_handler(exc, context):
    response = drf_exception_handler(exc, context)
    if response is not None:
        data = response.data
        detail = data.get("detail", "Please check the highlighted fields.") if isinstance(data, dict) else "The request could not be completed."
        response.data = {"detail": detail, "errors": data}
    return response
