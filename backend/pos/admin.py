from django.contrib import admin
from django.contrib.auth.admin import UserAdmin

from .models import (
    AuditLog,
    Branch,
    BranchStock,
    Category,
    CreditSale,
    Customer,
    Expense,
    Product,
    Sale,
    SaleItem,
    StockMovement,
    StockRequest,
    StockRequestItem,
    Supplier,
    User,
)


@admin.register(User)
class CustomUserAdmin(UserAdmin):
    fieldsets = UserAdmin.fieldsets + ((None, {'fields': ('role', 'branch', 'force_password_change')}),)
    list_display = ('username', 'first_name', 'last_name', 'role', 'branch', 'is_active')


admin.site.register(Branch)
admin.site.register(Category)
admin.site.register(Supplier)
admin.site.register(Customer)
admin.site.register(Product)
admin.site.register(BranchStock)
admin.site.register(StockMovement)
admin.site.register(Sale)
admin.site.register(SaleItem)
admin.site.register(CreditSale)
admin.site.register(Expense)
admin.site.register(StockRequest)
admin.site.register(StockRequestItem)
admin.site.register(AuditLog)