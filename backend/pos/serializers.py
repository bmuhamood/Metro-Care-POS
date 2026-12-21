from decimal import Decimal

from django.db import transaction
from django.utils import timezone
from rest_framework import serializers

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


class BranchSerializer(serializers.ModelSerializer):
    class Meta:
        model = Branch
        fields = '__all__'


class UserSerializer(serializers.ModelSerializer):
    password = serializers.CharField(write_only=True, required=False)

    class Meta:
        model = User
        fields = ('id', 'username', 'email', 'password', 'first_name', 'last_name', 'role', 'branch', 'is_active', 'force_password_change')

    def create(self, validated_data):
        password = validated_data.pop('password', '1234')
        user = User(**validated_data)
        user.set_password(password)
        user.save()
        return user

    def update(self, instance, validated_data):
        password = validated_data.pop('password', None)
        for key, value in validated_data.items():
            setattr(instance, key, value)
        if password:
            instance.set_password(password)
            instance.force_password_change = False
        instance.save()
        return instance


class CategorySerializer(serializers.ModelSerializer):
    class Meta:
        model = Category
        fields = '__all__'


class SupplierSerializer(serializers.ModelSerializer):
    class Meta:
        model = Supplier
        fields = '__all__'


class CustomerSerializer(serializers.ModelSerializer):
    credit_balance = serializers.DecimalField(max_digits=14, decimal_places=2, read_only=True)
    total_purchases = serializers.DecimalField(max_digits=14, decimal_places=2, read_only=True)

    class Meta:
        model = Customer
        fields = '__all__'


class ProductSerializer(serializers.ModelSerializer):
    class Meta:
        model = Product
        fields = '__all__'


class BranchStockSerializer(serializers.ModelSerializer):
    product_name = serializers.CharField(source='product.name', read_only=True)
    branch_name = serializers.CharField(source='branch.name', read_only=True)

    class Meta:
        model = BranchStock
        fields = '__all__'


class SaleItemSerializer(serializers.ModelSerializer):
    class Meta:
        model = SaleItem
        fields = ('id', 'product', 'quantity', 'unit_price', 'discount', 'vat_amount', 'total')


class SaleSerializer(serializers.ModelSerializer):
    items = SaleItemSerializer(many=True)
    branch_name = serializers.CharField(source='branch.name', read_only=True)
    cashier_name = serializers.SerializerMethodField()
    customer_name = serializers.CharField(source='customer.name', read_only=True)

    class Meta:
        model = Sale
        fields = '__all__'
        read_only_fields = ('cashier', 'profit')

    def get_cashier_name(self, obj):
        return f'{obj.cashier.first_name} {obj.cashier.last_name}'

    def create(self, validated_data):
        items_data = validated_data.pop('items')
        user = self.context['request'].user
        validated_data['cashier'] = user
        if user.role != User.Role.ADMIN:
            validated_data['branch'] = user.branch

        with transaction.atomic():
            invoice = validated_data.get('invoice_number')
            if not invoice:
                prefix = 'MAS' if validated_data['branch'].name.lower().startswith('masindi') else 'IGA'
                invoice = f'INV-{prefix}-{timezone.now().strftime("%Y%m%d%H%M%S")}'
                validated_data['invoice_number'] = invoice

            sale = Sale.objects.create(**validated_data)
            profit = Decimal('0')

            for item in items_data:
                product = item['product']
                quantity = item['quantity']
                stock, _ = BranchStock.objects.select_for_update().get_or_create(
                    product=product,
                    branch=sale.branch,
                    defaults={'quantity': Decimal('0')},
                )
                if stock.quantity < quantity:
                    raise serializers.ValidationError(f'Insufficient stock for {product.name}')
                previous = stock.quantity
                stock.quantity -= quantity
                stock.save()

                SaleItem.objects.create(sale=sale, **item)
                StockMovement.objects.create(
                    product=product,
                    branch=sale.branch,
                    movement_type=StockMovement.Type.SALE,
                    quantity=quantity,
                    previous_stock=previous,
                    new_stock=stock.quantity,
                    reason=f'Sale {sale.invoice_number}',
                    user=user,
                )
                profit += (product.selling_price - product.buying_price) * quantity - item.get('discount', Decimal('0'))

            sale.profit = profit
            sale.save(update_fields=['profit'])

            if sale.payment_method == 'credit' and sale.amount_paid < sale.total_amount and sale.customer:
                balance = sale.total_amount - sale.amount_paid
                CreditSale.objects.create(
                    sale=sale,
                    customer=sale.customer,
                    branch=sale.branch,
                    total_amount=sale.total_amount,
                    amount_paid=sale.amount_paid,
                    balance=balance,
                    status=CreditSale.Status.PARTIAL if sale.amount_paid > 0 else CreditSale.Status.PENDING,
                )

            AuditLog.objects.create(
                action='sale_created', module='sales', description=f'Sale {sale.invoice_number} created', user=user, branch=sale.branch
            )
            return sale


class CreditSaleSerializer(serializers.ModelSerializer):
    customer_name = serializers.CharField(source='customer.name', read_only=True)
    branch_name = serializers.CharField(source='branch.name', read_only=True)
    invoice_number = serializers.CharField(source='sale.invoice_number', read_only=True)

    class Meta:
        model = CreditSale
        fields = '__all__'


class ExpenseSerializer(serializers.ModelSerializer):
    branch_name = serializers.CharField(source='branch.name', read_only=True)

    class Meta:
        model = Expense
        fields = '__all__'
        read_only_fields = ('recorded_by',)

    def create(self, validated_data):
        user = self.context['request'].user
        validated_data['recorded_by'] = user
        if user.role != User.Role.ADMIN:
            validated_data['branch'] = user.branch
        return super().create(validated_data)


class StockRequestItemSerializer(serializers.ModelSerializer):
    class Meta:
        model = StockRequestItem
        fields = '__all__'
        read_only_fields = ('request',)


class StockRequestSerializer(serializers.ModelSerializer):
    items = StockRequestItemSerializer(many=True)
    branch_name = serializers.CharField(source='branch.name', read_only=True)

    class Meta:
        model = StockRequest
        fields = '__all__'
        read_only_fields = ('requested_by', 'approved_by', 'approved_at', 'status', 'total_cost')

    def create(self, validated_data):
        items_data = validated_data.pop('items')
        user = self.context['request'].user
        if user.role != User.Role.ADMIN:
            validated_data['branch'] = user.branch
        validated_data['requested_by'] = user
        validated_data['request_number'] = validated_data.get('request_number') or f'REQ-{timezone.now().strftime("%Y%m%d%H%M%S")}'
        total_cost = sum(item['total_cost'] for item in items_data)
        validated_data['total_cost'] = total_cost
        request_obj = StockRequest.objects.create(**validated_data)
        for item in items_data:
            StockRequestItem.objects.create(request=request_obj, **item)
        return request_obj


class StockMovementSerializer(serializers.ModelSerializer):
    class Meta:
        model = StockMovement
        fields = '__all__'


class AuditLogSerializer(serializers.ModelSerializer):
    class Meta:
        model = AuditLog
        fields = '__all__'